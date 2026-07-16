/**
 * TripDesignerView.mjs — P3.1 PR-N — Trip Designer 4-section form view.
 * =====================================================================
 *
 * Mounts into the shell's `canvas` slot (single-slot pattern per roadmap
 * §P3). Owns the form state machine for the 4-section plan-a-trip form
 * (Where · What · When · Conditions) pulled from
 * proposal/trip_designer_mockup.html.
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
 *     durationDays, forecastSource, completeFields: Set }
 *
 * Completion model (mockup: "5/6 REQ'D · 1 OPTIONAL"): required fields =
 * origin, activity, crew, startDate, durationDays, forecastSource (6).
 * destination is optional. CREATE TRIP stays aria-disabled until all 6
 * required are filled (roadmap §P3 acceptance: "aria-disabled='true' on
 * CREATE TRIP until all 6 required fields are filled").
 *
 * The view does NOT yet compute the Live Preview inspector (P3.2) — the
 * form is the P3.1 deliverable. CREATE TRIP is a no-op placeholder that
 * fires a warn-once (mirrors DashboardView's Customize placeholder) so
 * the wiring is visible without orphaning the canvas.
 *
 * Conventions (mirrors DashboardView.mjs + RailMounts.mjs):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-registers itself with globalShellRegistry at module init.
 *
 * Tests: src/views/TripDesignerView.tests.js
 */

// ─── Templates ─────────────────────────────────────────────────────────────

// Designer card header — title + quick-actions + status strip + presets.
// The status strip chips carry `data-field` so the mount() can flip
// `.complete`/`.incomplete` as the form fills. `td-progress` width is set
// from the completion count at mount + on every state change.
const HEADER_TEMPLATE = `
<section class="designer-card" aria-labelledby="td-title">
  <div class="row1">
    <div class="peak" aria-hidden="true">🗺️</div>
    <div style="flex: 1; min-width: 0;">
      <h1 id="td-title" data-i18n="designer.header.title">PLAN YOUR NEXT ADVENTURE</h1>
      <div class="sub" data-i18n="designer.header.sub">Tell us where, when, and how — we will dial in the rest.</div>
    </div>
    <div class="quick-acts">
      <button type="button" class="td-qa-btn" id="td-btn-favourites" data-i18n="designer.action.favourites">🌟 Favourites</button>
      <button type="button" class="td-qa-btn" id="td-btn-drafts" data-i18n="designer.action.drafts">📂 Saved Drafts</button>
      <button type="button" class="td-qa-btn" id="td-btn-preset" data-i18n="designer.action.preset">✏️ Save as Preset</button>
      <button type="button" class="td-qa-btn td-qa-primary" id="td-btn-create" aria-disabled="true" data-i18n="designer.action.create">🚀 CREATE TRIP</button>
    </div>
  </div>

  <div class="td-strip" role="status" aria-live="polite" id="td-strip">
    <span class="td-chip incomplete" data-field="origin"><span class="dot"></span><span data-i18n="designer.strip.origin">Origin set</span></span>
    <span class="td-chip incomplete" data-field="destination"><span class="dot"></span><span data-i18n="designer.strip.destination">Destination optional</span></span>
    <span class="td-chip incomplete" data-field="activity"><span class="dot"></span><span data-i18n="designer.strip.activity">Activity set</span></span>
    <span class="td-chip incomplete" data-field="crew"><span class="dot"></span><span data-i18n="designer.strip.crew">Crew set</span></span>
    <span class="td-chip incomplete" data-field="startDate"><span class="dot"></span><span data-i18n="designer.strip.dates">Dates set</span></span>
    <span class="td-chip incomplete" data-field="durationDays"><span class="dot"></span><span data-i18n="designer.strip.duration">Duration set</span></span>
    <span class="td-chip incomplete" data-field="forecastSource"><span class="dot"></span><span data-i18n="designer.strip.forecast">Forecast source</span></span>
    <span class="td-chip incomplete" data-field="apikey"><span class="dot"></span><span data-i18n="designer.strip.apikey">API key check</span></span>
    <div class="td-progress" style="margin-left: auto;"><div class="bar" id="td-progress-bar" style="width: 0%;"></div></div>
    <span class="td-progress-num" id="td-progress-num">0/6</span>
    <span class="td-progress-label" data-i18n="designer.strip.required">REQ'D · 1 OPTIONAL</span>
  </div>

  <div class="td-presets" role="group" aria-label="Quick trip presets" id="td-presets">
    <button type="button" class="td-preset" data-preset="dayhike" aria-pressed="false">
      <span class="pn" data-i18n="designer.preset.dayhike">Day Hike</span>
      <span class="pd" data-i18n="designer.preset.dayhike.d">8h · Light pack</span>
    </button>
    <button type="button" class="td-preset" data-preset="weekend" aria-pressed="false">
      <span class="pn" data-i18n="designer.preset.weekend">Weekend</span>
      <span class="pd" data-i18n="designer.preset.weekend.d">2d · Tent + bag</span>
    </button>
    <button type="button" class="td-preset" data-preset="backcountry" aria-pressed="false">
      <span class="pn" data-i18n="designer.preset.backcountry">Backcountry Loop</span>
      <span class="pd" data-i18n="designer.preset.backcountry.d">4–7d · Full kit</span>
    </button>
    <button type="button" class="td-preset" data-preset="thruhike" aria-pressed="false">
      <span class="pn" data-i18n="designer.preset.thruhike">Thru-hike Section</span>
      <span class="pd" data-i18n="designer.preset.thruhike.d">5–14d · Resupply</span>
    </button>
    <button type="button" class="td-preset" data-preset="custom" aria-pressed="false">
      <span class="pn" data-i18n="designer.preset.custom">Custom</span>
      <span class="pd" data-i18n="designer.preset.custom.d">Build from scratch</span>
    </button>
  </div>
</section>
`;

// Section 1 — Where (origin + optional destination).
const WHERE_TEMPLATE = `
<section class="td-form-section" role="region" aria-labelledby="td-where-title" id="td-sec-where">
  <div class="sec-h">
    <span class="num">1</span>
    <span class="title" id="td-where-title" data-i18n="designer.where.title">Where</span>
    <span class="badge" data-badge="where">✓ Set</span>
  </div>
  <div class="td-section-body">
    <div>
      <label class="td-field-label" for="td-origin" data-i18n="designer.where.originLabel">Origin</label>
      <div class="td-location-input-wrap">
        <button type="button" class="td-location-input" id="td-origin" aria-label="Origin location" data-field="origin">
          <span aria-hidden="true">📍</span>
          <span class="li-val placeholder" data-bind="td-origin-val" data-i18n="designer.where.origin.ph">Add your starting point</span>
        </button>
        <button type="button" class="td-icon-btn" id="td-origin-fav" aria-label="Open favourite locations">🌟</button>
      </div>
    </div>
    <div>
      <label class="td-field-label" for="td-dest" data-i18n="designer.where.destLabel">Destination <span style="opacity:0.6; font-weight:600;" data-i18n="designer.where.dest.note">(optional, requires Map plugin)</span></label>
      <div class="td-location-input-wrap">
        <button type="button" class="td-location-input" id="td-dest" aria-label="Destination location" data-field="destination">
          <span aria-hidden="true">🏁</span>
          <span class="li-val placeholder" data-bind="td-dest-val" data-i18n="designer.where.dest.ph">Add a destination to compute route</span>
        </button>
      </div>
    </div>
  </div>
</section>
`;

// Section 2 — What (activity + intensity, crew).
const WHAT_TEMPLATE = `
<section class="td-form-section" role="region" aria-labelledby="td-what-title" id="td-sec-what">
  <div class="sec-h">
    <span class="num">2</span>
    <span class="title" id="td-what-title" data-i18n="designer.what.title">What</span>
    <span class="badge" data-badge="what">✓ Set</span>
  </div>
  <div class="td-section-body">
    <div>
      <label class="td-field-label" data-i18n="designer.what.activityLabel">Activity & Intensity</label>
      <div class="td-activity-grid" role="radiogroup" aria-label="Activity and intensity" id="td-activity-grid">
        <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="walk" data-intensity="low">
          <div class="ai" aria-hidden="true">🚶</div><div class="an" data-i18n="designer.what.activity.walk">Walk</div><div class="al td-al.low" data-i18n="designer.what.intensity.low">Low</div>
        </button>
        <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="hike" data-intensity="mod">
          <div class="ai" aria-hidden="true">🏔️</div><div class="an" data-i18n="designer.what.activity.hike">Hike</div><div class="al td-al.mod" data-i18n="designer.what.intensity.mod">Mod</div>
        </button>
        <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="cycle" data-intensity="high">
          <div class="ai" aria-hidden="true">🚴</div><div class="an" data-i18n="designer.what.activity.cycle">Cycle</div><div class="al td-al.high" data-i18n="designer.what.intensity.high">High</div>
        </button>
        <button type="button" class="td-activity-opt" role="radio" aria-checked="false" data-activity="run" data-intensity="high">
          <div class="ai" aria-hidden="true">🏃</div><div class="an" data-i18n="designer.what.activity.run">Run</div><div class="al td-al.high" data-i18n="designer.what.intensity.high">High</div>
        </button>
      </div>
    </div>
    <div>
      <label class="td-field-label" data-i18n="designer.what.crewLabel">Adventure Crew</label>
      <div class="td-crew-row">
        <div class="td-crew-grid" role="radiogroup" aria-label="Adventure crew" id="td-crew-grid">
          <button type="button" class="td-crew-opt" role="radio" aria-checked="false" data-crew="solo">👤 <span data-i18n="designer.what.crew.solo">Solo</span></button>
          <button type="button" class="td-crew-opt" role="radio" aria-checked="false" data-crew="team">👥 <span data-i18n="designer.what.crew.team">Team</span></button>
        </div>
        <button type="button" class="td-icon-btn" id="td-crew-config" aria-label="Crew configuration" style="width: 44px;">⚙️</button>
      </div>
    </div>
  </div>
</section>
`;

// Section 3 — When (start date + duration slider).
const WHEN_TEMPLATE = `
<section class="td-form-section" role="region" aria-labelledby="td-when-title" id="td-sec-when">
  <div class="sec-h">
    <span class="num">3</span>
    <span class="title" id="td-when-title" data-i18n="designer.when.title">When</span>
    <span class="badge" data-badge="when">✓ Set</span>
  </div>
  <div class="td-form-row">
    <div>
      <label class="td-field-label" for="td-start" data-i18n="designer.when.startLabel">Trip Start Date & Time</label>
      <input type="datetime-local" id="td-start" class="td-form-input" data-field="startDate" />
    </div>
    <div>
      <label class="td-field-label" for="td-duration" data-i18n="designer.when.durationLabel">Trip Duration</label>
      <div class="td-slider-row">
        <div class="td-slider" id="td-duration" role="slider" aria-valuemin="1" aria-valuemax="7" aria-valuenow="4" aria-label="Trip duration in days" data-field="durationDays" tabindex="0">
          <div class="fill" id="td-duration-fill" style="width: 50%;"></div>
          <div class="thumb" id="td-duration-thumb" style="left: 50%;"></div>
        </div>
      </div>
      <div class="td-slider-days"><span>1d</span><span>2d</span><span>3d</span><span>4d</span><span>5d</span><span>6d</span><span>7d</span></div>
      <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 4px;">
        <span class="td-field-label" data-i18n="designer.when.range">Range</span>
        <div>
          <span class="td-duration-val" id="td-duration-val" data-bind="td-duration-val">4d</span>
          <div class="td-duration-lbl" data-i18n="designer.when.duration.overnight">Overnight Loop</div>
        </div>
      </div>
    </div>
  </div>
</section>
`;

// Section 4 — Conditions (forecast source radios).
const CONDITIONS_TEMPLATE = `
<section class="td-form-section" role="region" aria-labelledby="td-cond-title" id="td-sec-cond">
  <div class="sec-h">
    <span class="num">4</span>
    <span class="title" id="td-cond-title" data-i18n="designer.cond.title">Conditions</span>
    <span class="badge" data-badge="cond">✓ Set</span>
  </div>
  <div class="td-section-body">
    <div>
      <label class="td-field-label" data-i18n="designer.cond.forecastLabel">Forecast Source</label>
      <div class="td-radio-grid" role="radiogroup" aria-label="Forecast source" id="td-forecast-grid">
        <button type="button" class="td-radio-opt" role="radio" aria-checked="false" data-forecast="live">
          <div class="rn" data-i18n="designer.cond.live">Live Data</div>
          <div class="rd" data-i18n="designer.cond.live.d">Real weather for your dates from OpenWeather</div>
          <span class="td-plugin-badge" data-i18n="designer.cond.live.badge">🌤️ Weather</span>
        </button>
        <button type="button" class="td-radio-opt" role="radio" aria-checked="false" data-forecast="mock">
          <div class="rn" data-i18n="designer.cond.mock">Mock Simulator</div>
          <div class="rd" data-i18n="designer.cond.mock.d">Test your kit against a synthetic scenario</div>
          <span class="td-plugin-badge" data-i18n="designer.cond.mock.badge">🧪 Mock</span>
        </button>
      </div>
    </div>
    <div class="td-hint">
      <span class="h-ico" aria-hidden="true">🔑</span>
      <span><strong data-i18n="designer.cond.apikey">OpenWeather API key required</strong> — <span data-i18n="designer.cond.apikey.note">your Live forecast will use the cached key from Preferences → Integrations.</span> <a type="button" id="td-add-key" data-i18n="designer.cond.apikey.add">Add key →</a></span>
    </div>
  </div>
</section>
`;

// Root template — header + 4 sections, wrapped in the view container.
const TRIPDESIGNER_TEMPLATE =
  '<div class="tripdesigner-view" id="tripdesigner-view">' +
    HEADER_TEMPLATE +
    WHERE_TEMPLATE +
    WHAT_TEMPLATE +
    WHEN_TEMPLATE +
    CONDITIONS_TEMPLATE +
  '</div>';

// ─── Constants & defaults ───────────────────────────────────────────────────

const REQUIRED_FIELDS = ['origin', 'activity', 'crew', 'startDate', 'durationDays', 'forecastSource'];
const DURATION_MIN = 1;
const DURATION_MAX = 7;
// Default start date — next Friday 06:00 (mockup uses Aug 14). Deterministic
// in tests via props.startDateOverride.
const DESIGNER_DRAFT_KEY = 'td_shell_designer_draft';

/**
 * Initialize (or read) the form state singleton on window. Returns the
 * same object reference across calls so the rail + persistence share it.
 * @returns {object}
 */
function tdGetState() {
  if (typeof window === 'undefined') return {};
  if (!window.__tripDesignerState) {
    window.__tripDesignerState = {
      origin: '',
      destination: '',
      activity: '',
      intensity: '',
      crew: '',
      startDate: '',
      durationDays: 4,
      forecastSource: '',
      completeFields: {},
    };
  }
  return window.__tripDesignerState;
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
  for (const f of REQUIRED_FIELDS) {
    const v = state[f];
    const filled = f === 'durationDays' ? (typeof v === 'number' && v >= DURATION_MIN) : (!!v);
    if (filled) n++;
  }
  return n;
}

function tdAllRequiredComplete(state) {
  return tdRequiredComplete(state) === REQUIRED_FIELDS.length;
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

  const locale = props.locale || 'en';

  // Apply i18n first so the final innerHTML is locale-correct.
  const localized = tdApplyI18n(TRIPDESIGNER_TEMPLATE, locale);
  canvasEl.innerHTML = localized;

  // Seed the start-date input with a deterministic default (next Friday
  // 06:00) unless the caller overrides it (tests pass a fixed value).
  const startDateInput = canvasEl.querySelector('#td-start');
  if (startDateInput) {
    startDateInput.value = props.startDateOverride || tdDefaultStartISO();
  }

  // Wire all interactive controls.
  tdWireHeader(canvasEl);
  tdWireWhere(canvasEl);
  tdWireWhat(canvasEl);
  tdWireWhen(canvasEl);
  tdWireConditions(canvasEl);

  // Recompute completion state + reflect it in the strip + CREATE button.
  const state = tdGetState();
  tdRefreshCompletion(canvasEl, state);

  // Flip the shell mode to "designing" (purple accent + DRAFT MODE footer).
  // Reading the flag at mount time (not module init) — mirrors the
  // DashboardView PLAN-NEW click that calls globalShellMode.set('designing').
  if (typeof window !== 'undefined' && window.globalShellMode &&
      typeof window.globalShellMode.set === 'function') {
    try { window.globalShellMode.set('designing'); } catch (_) {}
  }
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
  // CREATE TRIP — gated on completion (warn-once placeholder for P3.1).
  const createBtn = canvasEl.querySelector('#td-btn-create');
  if (createBtn && typeof createBtn.addEventListener === 'function') {
    createBtn.addEventListener('click', function () {
      const state = tdGetState();
      if (!tdAllRequiredComplete(state)) return; // disabled guard
      if (typeof window !== 'undefined' && !window.__tdCreateWarnEmitted) {
        window.__tdCreateWarnEmitted = true;
        if (window.console && window.console.warn) {
          window.console.warn('[TripDesignerView] CREATE TRIP click: Live Preview inspector + trip generation land in P3.2/P3.3 — the form is the P3.1 deliverable.');
        }
      }
    });
  }
  // Favourites / Saved Drafts / Save as Preset — placeholder n/o handlers.
  ['#td-btn-favourites', '#td-btn-drafts', '#td-btn-preset'].forEach(function (sel) {
    const b = canvasEl.querySelector(sel);
    if (b && typeof b.addEventListener === 'function') {
      b.addEventListener('click', function () {
        if (typeof window !== 'undefined' && !window.__tdHeaderWarnEmitted) {
          window.__tdHeaderWarnEmitted = true;
          if (window.console && window.console.warn) {
            window.console.warn('[TripDesignerView] Header action (' + sel + ') is a placeholder in P3.1.');
          }
        }
      });
    }
  });
  // Quick presets — select one (single-select), clears the others.
  const presets = canvasEl.querySelectorAll('#td-presets .td-preset');
  for (let i = 0; i < presets.length; i++) {
    presets[i].addEventListener('click', function () {
      for (let j = 0; j < presets.length; j++) presets[j].setAttribute('aria-pressed', 'false');
      presets[i].setAttribute('aria-pressed', 'true');
    });
  }
  // Add key hint — warn-once placeholder (P5 Preferences panel owns it).
  const addKey = canvasEl.querySelector('#td-add-key');
  if (addKey && typeof addKey.addEventListener === 'function') {
    addKey.addEventListener('click', function () {
      if (typeof window !== 'undefined' && !window.__tdAddKeyWarnEmitted) {
        window.__tdAddKeyWarnEmitted = true;
        if (window.console && window.console.warn) {
          window.console.warn('[TripDesignerView] Add OpenWeather key → opens Preferences → Integrations (P5).');
        }
      }
    });
  }
}

// ─── Section 1: Where ───────────────────────────────────────────────────────

function tdWireWhere(canvasEl) {
  const origin = canvasEl.querySelector('#td-origin');
  if (origin && typeof origin.addEventListener === 'function') {
    origin.addEventListener('click', function () {
      // P3.1: open the favourite-location picker is deferred; accept a typed
      // value via window.prompt for now (functional, no orphan). The mockup
      // wires this to globalRequestHomeLocation() — P3.3 wiring point.
      const val = (typeof window !== 'undefined' && typeof window.prompt === 'function')
        ? window.prompt('Origin location') : 'Origin';
      if (val) tdSetField(canvasEl, 'origin', val);
    });
  }
  const dest = canvasEl.querySelector('#td-dest');
  if (dest && typeof dest.addEventListener === 'function') {
    dest.addEventListener('click', function () {
      const val = (typeof window !== 'undefined' && typeof window.prompt === 'function')
        ? window.prompt('Destination location (optional)') : '';
      if (val) tdSetField(canvasEl, 'destination', val);
    });
  }
  const fav = canvasEl.querySelector('#td-origin-fav');
  if (fav && typeof fav.addEventListener === 'function') {
    fav.addEventListener('click', function () {
      if (typeof window !== 'undefined' && !window.__tdFavWarnEmitted) {
        window.__tdFavWarnEmitted = true;
        if (window.console && window.console.warn) {
          window.console.warn('[TripDesignerView] Favourite locations picker opens in P5 (Favourites panel).');
        }
      }
    });
  }
}

// ─── Section 2: What ────────────────────────────────────────────────────────

function tdWireWhat(canvasEl) {
  const activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (let i = 0; i < activityOpts.length; i++) {
    activityOpts[i].addEventListener('click', function () {
      for (let j = 0; j < activityOpts.length; j++) {
        activityOpts[j].setAttribute('aria-checked', 'false');
      }
      activityOpts[i].setAttribute('aria-checked', 'true');
      const a = activityOpts[i].getAttribute('data-activity');
      const intensity = activityOpts[i].getAttribute('data-intensity');
      const state = tdGetState();
      state.activity = a;
      state.intensity = intensity;
      tdRefreshCompletion(canvasEl, state);
    });
  }
  const crewOpts = canvasEl.querySelectorAll('#td-crew-grid .td-crew-opt');
  for (let i = 0; i < crewOpts.length; i++) {
    crewOpts[i].addEventListener('click', function () {
      for (let j = 0; j < crewOpts.length; j++) {
        crewOpts[j].setAttribute('aria-checked', 'false');
      }
      crewOpts[i].setAttribute('aria-checked', 'true');
      const state = tdGetState();
      state.crew = crewOpts[i].getAttribute('data-crew');
      tdRefreshCompletion(canvasEl, state);
    });
  }
  const crewCfg = canvasEl.querySelector('#td-crew-config');
  if (crewCfg && typeof crewCfg.addEventListener === 'function') {
    crewCfg.addEventListener('click', function () {
      if (typeof window !== 'undefined' && !window.__tdCrewWarnEmitted) {
        window.__tdCrewWarnEmitted = true;
        if (window.console && window.console.warn) {
          window.console.warn('[TripDesignerView] Crew configuration modal opens in P5 (Crew panel).');
        }
      }
    });
  }
}

// ─── Section 3: When ────────────────────────────────────────────────────────

function tdWireWhen(canvasEl) {
  const start = canvasEl.querySelector('#td-start');
  if (start && typeof start.addEventListener === 'function') {
    start.addEventListener('change', function () {
      tdSetField(canvasEl, 'startDate', start.value || '');
    });
  }
  const slider = canvasEl.querySelector('#td-duration');
  if (slider && typeof slider.addEventListener === 'function') {
    slider.addEventListener('click', function (ev) {
      // Click position within the slider maps to a day 1..7.
      const rect = (typeof slider.getBoundingClientRect === 'function') ? slider.getBoundingClientRect() : null;
      let days = 4;
      if (rect && rect.width) {
        const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
        days = Math.round(DURATION_MIN + ratio * (DURATION_MAX - DURATION_MIN));
        days = Math.max(DURATION_MIN, Math.min(DURATION_MAX, days));
      }
      tdSetDuration(canvasEl, days);
    });
    slider.addEventListener('keydown', function (ev) {
      const state = tdGetState();
      let days = (typeof state.durationDays === 'number') ? state.durationDays : 4;
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') days++;
      else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') days--;
      else if (ev.key === 'Home') days = DURATION_MIN;
      else if (ev.key === 'End') days = DURATION_MAX;
      else return;
      ev.preventDefault();
      days = Math.max(DURATION_MIN, Math.min(DURATION_MAX, days));
      tdSetDuration(canvasEl, days);
    });
  }
}

function tdSetDuration(canvasEl, days) {
  const state = tdGetState();
  state.durationDays = days;
  const pct = (days - DURATION_MIN) / (DURATION_MAX - DURATION_MIN) * 100;
  const fill = canvasEl.querySelector('#td-duration-fill');
  if (fill) fill.style.width = pct + '%';
  const thumb = canvasEl.querySelector('#td-duration-thumb');
  if (thumb) thumb.style.left = pct + '%';
  const slider = canvasEl.querySelector('#td-duration');
  if (slider) slider.setAttribute('aria-valuenow', String(days));
  const valEl = canvasEl.querySelector('#td-duration-val');
  if (valEl) valEl.textContent = days + 'd';
  tdRefreshCompletion(canvasEl, state);
}

// ─── Section 4: Conditions ──────────────────────────────────────────────────

function tdWireConditions(canvasEl) {
  const opts = canvasEl.querySelectorAll('#td-forecast-grid .td-radio-opt');
  for (let i = 0; i < opts.length; i++) {
    opts[i].addEventListener('click', function () {
      for (let j = 0; j < opts.length; j++) {
        opts[j].setAttribute('aria-checked', 'false');
      }
      opts[i].setAttribute('aria-checked', 'true');
      const state = tdGetState();
      state.forecastSource = opts[i].getAttribute('data-forecast');
      tdRefreshCompletion(canvasEl, state);
    });
  }
}

// ─── Field setter + completion refresh ──────────────────────────────────────

function tdSetField(canvasEl, field, value) {
  const state = tdGetState();
  state[field] = value;
  // Update the visible placeholder/value span for location fields.
  if (field === 'origin' || field === 'destination') {
    const bind = field === 'origin' ? '[data-bind="td-origin-val"]' : '[data-bind="td-dest-val"]';
    const el = canvasEl.querySelector(bind);
    if (el) {
      el.textContent = value;
      el.classList.remove('placeholder');
    }
  }
  tdRefreshCompletion(canvasEl, state);
}

function tdRefreshCompletion(canvasEl, state) {
  if (!canvasEl || !state) return;
  const filled = {
    origin: !!state.origin,
    destination: !!state.destination, // optional — never blocks
    activity: !!state.activity,
    crew: !!state.crew,
    startDate: !!state.startDate,
    durationDays: (typeof state.durationDays === 'number' && state.durationDays >= DURATION_MIN),
    forecastSource: !!state.forecastSource,
    apikey: tdHasOpenWeatherKey(),
  };
  // Status strip chips.
  const chips = canvasEl.querySelectorAll('#td-strip .td-chip');
  for (let i = 0; i < chips.length; i++) {
    const f = chips[i].getAttribute('data-field');
    if (!f) continue;
    const isComplete = !!filled[f];
    chips[i].classList.toggle('complete', isComplete);
    chips[i].classList.toggle('incomplete', !isComplete);
  }
  // Section badges.
  const map = { where: 'origin', what: 'activity', when: 'startDate', cond: 'forecastSource' };
  for (const sec in map) {
    if (!Object.prototype.hasOwnProperty.call(map, sec)) continue;
    const badge = canvasEl.querySelector('[data-badge="' + sec + '"]');
    if (badge) {
      const on = !!filled[map[sec]];
      badge.classList.toggle('complete', on);
      badge.textContent = on ? '✓ Set' : 'Set';
    }
  }
  // Progress bar + count.
  const complete = tdRequiredComplete(state);
  const total = REQUIRED_FIELDS.length;
  const pct = (complete / total) * 100;
  const bar = canvasEl.querySelector('#td-progress-bar');
  if (bar) bar.style.width = pct + '%';
  const num = canvasEl.querySelector('#td-progress-num');
  if (num) num.textContent = complete + '/' + total;
  // CREATE TRIP button enabled only when all required complete.
  const createBtn = canvasEl.querySelector('#td-btn-create');
  if (createBtn) {
    const all = tdAllRequiredComplete(state);
    if (all) createBtn.removeAttribute('aria-disabled');
    else createBtn.setAttribute('aria-disabled', 'true');
  }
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

// ─── Unmount ────────────────────────────────────────────────────────────────

function globalUnmountTripDesignerView(canvasEl) {
  if (!canvasEl) return;
  canvasEl.innerHTML = '';
}

// ─── Auto-registration ──────────────────────────────────────────────────────

if (typeof window !== 'undefined') {
  // Expose the mount contract on window for the shell bootstrap + tests.
  window.globalMountTripDesignerView = globalMountTripDesignerView;
  window.globalUnmountTripDesignerView = globalUnmountTripDesignerView;
  window.globalApplyTripDesignerI18n = tdApplyI18n;
  window.__tripDesignerReady = true;

  // Register as the canvas slot owner. Single-slot pattern: unregister any
  // prior owner (DashboardView) BEFORE registering — the registry throws on
  // duplicate per src/shell/registry.mjs#Option C loud-failure contract.
  if (window.globalShellRegistry && typeof window.globalShellRegistry.register === 'function') {
    try {
      if (window.globalShellRegistry.has && window.globalShellRegistry.has('canvas')) {
        window.globalShellRegistry.unregister('canvas');
      }
      window.globalShellRegistry.register('canvas', globalMountTripDesignerView);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[TripDesignerView] canvas slot registration issue:', e && e.message);
    }
  }
}
