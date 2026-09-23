/* triggers.mjs — TripDesigner ✨ Triggers helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 *
 * The ✨ Triggers popover answers "what is driving this trip?" while the trip
 * is still being configured — the same control the Active Trip side panel
 * used to inject into its widget head (user request: move it to the Trip
 * Designer, where those inputs are actually being edited). It therefore reads
 * the DESIGNER's live state (`tdGetState`), not a persisted draft snapshot, so
 * a row appears the moment its section is filled instead of on the next save.
 *
 * One builder, one pop: `tdBuildTripTriggers` is pure over
 * `(state, risks)`, `tdFillTriggersPop` renders it, and `tdWireTriggers` is
 * the only click/keyboard/outside-click wiring — so the button can be
 * re-rendered by any refresh path without stacking listeners.
 */

// Activity → glyph. The designer's ids (state.mjs's #td-activity-grid):
// walk / hike / run / cycle / custom. The mountain is the shared SVG (the
// hike chip draws it too); the rest are emoji-presentation glyphs.
var TD_TRIGGER_ACTIVITY_ICONS = {
  walk: '🚶',
  hike: '⛰️',
  run: '🏃',
  cycle: '🚴',
  custom: '✏️',
};

// Intensity → dictionary key tail + the English fallback the row reads with
// no dictionary loaded (same Low/Medium/High wording the chips row uses).
var TD_TRIGGER_INTENSITY_KEYS = { low: 'low', mod: 'mod', high: 'high' };
var TD_TRIGGER_INTENSITY_FALLBACK = { low: 'Low', mod: 'Medium', high: 'High' };

// Teardown handle for tdWireTriggers' document listeners (see
// tdUnwireTriggers). Declared before use so the wire never reads a
// not-yet-hoisted binding.
var _tdTriggersCleanup = null;

/** Is the trip's duration actually SET? `durationDays` carries a 0.1-day
 *  default from the store, so the raw number can't answer it — the summary
 *  row uses DURATION_MIN for the same reason. Without this every fresh
 *  designer reported a "Quick trip" trigger the user never chose. */
function _tdTriggersDurationSet(state) {
  var days = state && state.durationDays;
  if (typeof days !== 'number' || !(days > 0)) return false;
  if (state.durationSource) return true;
  return days > 0.1; // the store's untouched default
}

/** Packed item count from the shared checklist key (same source the Gear
 *  Pack widget and the Active Trip's gear row read). */
function _tdTriggersPackedCount() {
  var packed = 0;
  try {
    var raw = (typeof window !== 'undefined' && window.localStorage)
      ? window.localStorage.getItem('td_gear_checklist')
      : null;
    if (raw) {
      var obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') {
        for (var k in obj) { if (obj[k]) packed++; }
      }
    }
  } catch (_) { /* private mode / malformed value — treat as nothing packed */ }
  return packed;
}

/** Live weather tags for the current location (cold / rain / wind). Reads the
 *  same service the Conditions card uses and stays silent when no payload is
 *  cached — a trigger row must never claim conditions nobody measured. */
function _tdTriggersWeatherTags(state) {
  if (typeof tdIsPluginEnabled === 'function' && !tdIsPluginEnabled('weather')) return [];
  var tags = [];
  try {
    var ws = (typeof window !== 'undefined')
      ? (window.__tdWeatherService || window.WeatherInteractor || null)
      : null;
    if (!ws || typeof ws.getWeatherData !== 'function') return tags;
    var data = ws.getWeatherData((state && state.origin) || '', false, (state && state.forecastSource) || 'live');
    var cur = data && data.current;
    if (!cur) return tags;
    if (typeof cur.temp === 'number' && cur.temp < 5) tags.push(tdI18nText('designer.triggers.tagCold', 'Cold'));
    if (typeof cur.rain === 'number' && cur.rain >= 30) tags.push(tdI18nText('designer.triggers.tagRain', 'Rain'));
    if (typeof cur.wind === 'number' && cur.wind >= 25) tags.push(tdI18nText('designer.triggers.tagWind', 'Wind'));
  } catch (_) { /* no service yet — the row is simply absent */ }
  return tags;
}

/**
 * The trip's trigger rows: [{ icon, label }], in the order the sections read
 * (What → When → Details → Live conditions → Warnings → Route).
 *
 * @param {object} state — designer state (tdGetState()), optional
 * @param {Array}  risks — pre-derived advisory rows (tdEnvDeriveRisks);
 *                         passed in so the caller pays for that derivation once
 */
globalThis.tdBuildTripTriggers = function tdBuildTripTriggers(state, risks) {
  var out = [];
  if (!state) state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (!state) return out;

  // A trip that does not exist yet reports NOTHING. The gear / journal / route
  // rows below are unconditional (they describe the trip's setup, not a value
  // the user typed), so without this gate a designer the user just opened
  // would list "Gear pack on · 0 items / No route loaded" as if a trip were in
  // progress — and the empty state could never be reached.
  var started = !!(state.origin || state.destination || state.activity
    || state.startDate || state.routeId);
  if (!started) return out;

  if (state.activity) {
    var label = (typeof tdActivityChipLabel === 'function')
      ? tdActivityChipLabel(state.activity)
      : state.activity;
    out.push({
      icon: TD_TRIGGER_ACTIVITY_ICONS[state.activity] || '⛰️',
      label: tdI18nFmt('designer.triggers.activity', '{activity} activity', { activity: label }),
    });
  }
  if (state.intensity) {
    var slot = TD_TRIGGER_INTENSITY_KEYS[state.intensity];
    var level = slot
      ? tdI18nText('designer.what.intensity.' + slot, TD_TRIGGER_INTENSITY_FALLBACK[slot])
      : state.intensity;
    out.push({
      icon: '⚡',
      label: tdI18nFmt('designer.triggers.intensity', '{level} intensity', { level: level }),
    });
  }

  // The trip's SHAPE, not its length: an overnight plan stores a fractional
  // duration (the distance to tomorrow's sunrise), so the number alone can
  // never answer which of these two rows applies.
  if (_tdTriggersDurationSet(state)) {
    if (state.durationSource === 'overnight') {
      var pitchOn = (typeof tdIsPluginEnabled === 'function') && tdIsPluginEnabled('pitch');
      out.push({
        icon: '⛺',
        label: pitchOn
          ? tdI18nText('designer.triggers.overnightPitch', 'Overnight trip — Pitch Guide active')
          : tdI18nText('designer.triggers.overnight', 'Overnight trip'),
      });
    } else {
      out.push({
        icon: '⚡',
        label: tdI18nText('designer.triggers.quick', 'Quick trip — no pitch guide'),
      });
    }
  }

  var gearOn = (typeof tdIsPluginEnabled === 'function') && tdIsPluginEnabled('gearManager');
  var packed = gearOn ? _tdTriggersPackedCount() : 0;
  out.push({
    icon: '🎒',
    label: gearOn
      ? tdI18nFmt('designer.triggers.gearOn', 'Gear pack on · {n} items', { n: packed })
      : tdI18nText('designer.triggers.gearOff', 'Gear pack off'),
  });
  var journalOn = (typeof tdIsPluginEnabled === 'function') && tdIsPluginEnabled('journal');
  out.push({
    icon: '📓',
    label: journalOn
      ? tdI18nText('designer.triggers.journalOn', 'Journal enabled')
      : tdI18nText('designer.triggers.journalOff', 'Journal off'),
  });

  var tags = _tdTriggersWeatherTags(state);
  if (tags.length) {
    out.push({
      icon: '🌧️',
      label: tdI18nFmt('designer.triggers.weather', '{tags} picked up', { tags: tags.join(' · ') }),
    });
  }

  // Warning severity from the designer's own risk seam (tdEnvDeriveRisks —
  // the Quick Risks card's list), which the caller derives once and hands in.
  var highCnt = 0;
  var medCnt = 0;
  if (Array.isArray(risks)) {
    for (var i = 0; i < risks.length; i++) {
      if (risks[i] && risks[i].severity === 'high') highCnt++;
      else if (risks[i] && risks[i].severity === 'med') medCnt++;
    }
  }
  if (highCnt || medCnt) {
    out.push({
      icon: '🚩',
      label: tdI18nFmt('designer.triggers.warnings', '{high} high · {med} med warnings', { high: highCnt, med: medCnt }),
    });
  }

  // Cache rows (user request: "in triggers show if offline/cached for forecast
  // and or maps"). They are MEASURED by the module that owns offline truth
  // (offline.mjs imports js/offline-readiness.mjs), so this file never reads a
  // cache key itself — a missing module simply contributes no row.
  if (typeof tdOfflineCacheTriggers === 'function') {
    try {
      var cacheRows = tdOfflineCacheTriggers(state) || [];
      for (var c = 0; c < cacheRows.length; c++) {
        if (cacheRows[c] && cacheRows[c].label) out.push(cacheRows[c]);
      }
    } catch (_) { /* no measurement — no claim */ }
  }

  // Route: a loaded route says how it is going to be followed (user request:
  // "in triggers shows if the route has a calculated route (steps)"). A
  // CALCULATED route carries the router's step list; one that was only loaded
  // from the library states its stops instead, so the row never reads as
  // "calculated" when nothing was routed.
  var routeLoaded = !!(state.routeId || (state.route && state.route.waypoints));
  var routeLabel = routeLoaded
    ? tdI18nText('designer.triggers.routeOn', 'Route loaded')
    : tdI18nText('designer.triggers.routeOff', 'No route loaded');
  if (routeLoaded) {
    var steps = [];
    var stops = 0;
    try {
      var RU = (typeof window !== 'undefined') ? window.RouteUiHelpers : null;
      if (RU) {
        var resolved = (typeof RU.resolveActiveRoute === 'function')
          ? RU.resolveActiveRoute(state, { synthesize: false }) : null;
        if (resolved && typeof RU.routeSteps === 'function') {
          steps = RU.routeSteps(resolved) || [];
        }
        if (typeof RU.readActiveRouteWaypoints === 'function') {
          stops = (RU.readActiveRouteWaypoints(state) || []).length;
        }
      }
    } catch (_) { /* route seam unavailable — keep the plain row */ }
    if (steps.length) {
      routeLabel = tdI18nFmt('designer.triggers.routeCalc', 'Calculated route · {n} steps', { n: steps.length });
    } else if (stops > 1) {
      routeLabel = tdI18nFmt('designer.triggers.routeStops', 'Route loaded · {n} stops', { n: stops });
    }
  }
  out.push({
    icon: routeLoaded ? '🌍' : '🗺️',
    label: routeLabel,
  });
  return out;
};

/** Render the trigger rows into a pop element (idempotent — every open
 *  re-fills, so a stale list can never be shown). */
globalThis.tdFillTriggersPop = function tdFillTriggersPop(pop, state, risks) {
  if (!pop) return;
  if (!state && typeof tdGetState === 'function') state = tdGetState();
  // The warning row reads the designer's own risk seam. The CALL happens at
  // open time (never on every state change), so the derivation is paid once
  // per look instead of once per keystroke; a caller that already has the
  // list (the Quick Risks card) can hand it in.
  if (!Array.isArray(risks) && typeof tdEnvDeriveRisks === 'function') {
    try { risks = tdEnvDeriveRisks(state, null); } catch (_) { risks = null; }
  }
  var items = tdBuildTripTriggers(state, risks);
  if (!items.length) {
    pop.innerHTML = '<div class="td-triggers-item"><span class="td-triggers-ico" aria-hidden="true">ℹ️</span>'
      + '<span class="td-triggers-label">'
      + tdI18nText('designer.triggers.empty', 'No trip data yet — triggers appear once the trip is set.')
      + '</span></div>';
    return;
  }
  var html = [];
  for (var i = 0; i < items.length; i++) {
    html.push('<div class="td-triggers-item" role="listitem">'
      + '<span class="td-triggers-ico" aria-hidden="true">' + items[i].icon + '</span>'
      + '<span class="td-triggers-label">' + tdEscapeHtml(items[i].label) + '</span>'
      + '</div>');
  }
  pop.innerHTML = html.join('');
};

/** Wire the Triggers control inside a designer canvas / inspector root.
 *  Safe to call from every refresh: it no-ops once the element is wired, and
 *  the pop's rows are re-filled on each open (never cached). */
globalThis.tdWireTriggers = function tdWireTriggers(rootEl) {
  if (!rootEl || typeof rootEl.querySelector !== 'function') return;
  var btn = rootEl.querySelector('#td-triggers-btn');
  var pop = rootEl.querySelector('#td-triggers-pop');
  if (!btn || !pop) return;
  if (btn.getAttribute && btn.getAttribute('data-wired-triggers') !== null) return;
  if (btn.setAttribute) btn.setAttribute('data-wired-triggers', '');
  var setOpen = function (open) {
    if (btn.setAttribute) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    pop.hidden = !open;
  };
  var toggle = function () {
    // Fill on OPEN, from the live state — the pop can never show a row the
    // trip no longer has (or miss one it just gained).
    if (pop.hidden) tdFillTriggersPop(pop);
    setOpen(!!pop.hidden);
  };
  btn.addEventListener('click', function (e) {
    // The button lives inside the summary card's toggle head — the card must
    // not collapse under the popover.
    if (e && e.stopPropagation) e.stopPropagation();
    toggle();
  });
  btn.addEventListener('keydown', function (e) {
    if (!e || (e.key !== 'Enter' && e.key !== ' ')) return;
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
    toggle();
  });
  // Outside click + Escape close. Bound to the document (the pop is
  // positioned against the head, and the click may land anywhere), torn down
  // by the mount cycle's own cleanup so re-mounts never stack handlers.
  var closer = function (e) {
    if (pop.hidden) return;
    if (e && e.target && typeof e.target.closest === 'function'
        && e.target.closest('#td-triggers-btn, #td-triggers-pop')) return;
    setOpen(false);
  };
  var keyEscape = function (e) {
    if (e && e.key === 'Escape' && !pop.hidden) setOpen(false);
  };
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', closer);
    document.addEventListener('keydown', keyEscape);
    _tdTriggersCleanup = function () {
      try { document.removeEventListener('click', closer); } catch (_) {}
      try { document.removeEventListener('keydown', keyEscape); } catch (_) {}
    };
  }
};

globalThis.tdUnwireTriggers = function tdUnwireTriggers() {
  if (_tdTriggersCleanup) {
    try { _tdTriggersCleanup(); } catch (_) {}
    _tdTriggersCleanup = null;
  }
};
