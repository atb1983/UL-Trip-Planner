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
 * `(state, risks, canvasEl)`, `tdFillTriggersPop` renders it, and
 * `tdWireTriggers` is the only click/keyboard/outside-click wiring — so the
 * button can be re-rendered by any refresh path without stacking listeners.
 *
 * Four rows read a MEASURED state rather than a value the user typed, and each
 * one delegates to the seam that already owns that measurement:
 *   • the trip SHAPE (overnight / day / multi-day) via tdDurationTypeInfo, so a
 *     3-day plan never reads as a quick trip;
 *   • whether the forecast AND the map area are on the device (offline.mjs's
 *     tdOfflineCacheSummary → js/offline-readiness.mjs) — nothing is inferred
 *     from a plugin flag or navigator.onLine;
 *   • the hazard counts the caller's risk list (tdEnvDeriveRisks) reports;
 *   • whether the applied route carries turn-by-turn steps (RouteUiHelpers).
 */

// Activity → glyph. The drawing is NOT defined here: it is the app's one
// activity icon (`js/activity-icons.mjs`, published as
// `globalThis.ActivityIcons`), the same SVG + tint the designer's grid tile
// uses. The emoji map this replaced drew 🚶 / ⛰️ / 🏃 / 🚴 beside a tile that
// drew stroke SVGs (user request: one source of truth).
function tdActivityGlyph(activity) {
  var api = (typeof globalThis !== 'undefined') ? globalThis.ActivityIcons : null;
  return (api && typeof api.svg === 'function') ? api.svg(activity) : '';
}

// Intensity → dictionary key tail + the English fallback the row reads with
// no dictionary loaded (same Low/Medium/High wording the chips row uses).
//
// `veryHigh` is REQUIRED here: the effort ladder's top tier is `veryHigh`
// (run), and without an entry the row fell through to the raw enum and printed
// "veryHigh intensity" — the internal token, title-cased by nobody (user
// request: "this should say Very High Intensity"). The dictionary already
// carries `designer.what.intensity.veryHigh` ("Very High" / "Muy Alta"), so the
// row now reads through the same labels the activity chips use.
var TD_TRIGGER_INTENSITY_KEYS = { low: 'low', mod: 'mod', high: 'high', veryHigh: 'veryHigh' };
var TD_TRIGGER_INTENSITY_FALLBACK = { low: 'Low', mod: 'Medium', high: 'High', veryHigh: 'Very High' };

// Teardown handle for tdWireTriggers' document listeners (see
// tdUnwireTriggers). Declared before use so the wire never reads a
// not-yet-hoisted binding.
var _tdTriggersCleanup = null;

/** Is the trip's duration actually SET? `durationDays` carries a 0.1-day
 *  default from the store, so the raw number can't answer it — the summary
 *  row uses DURATION_MIN for the same reason. Without this every fresh
 *  designer reported a "Quick trip" trigger the user never chose.
 *
 *  The untouched default is EXACTLY 0.1 day (⚡ Quick, 2-3h), so that value is
 *  the one thing that means "nothing chosen yet". `days > 0.1` also rejected
 *  every plan SHORTER than the seed, including a 1-hour range the 📐 picker can
 *  now confirm (`DURATION_MIN` is one hour) — a plan the user explicitly
 *  dragged was then reported as unset. Any value that clears the floor and is
 *  not the seed itself was chosen. */
function _tdTriggersDurationSet(state) {
  var days = state && state.durationDays;
  var min = (typeof DURATION_MIN === 'number') ? DURATION_MIN : (1 / 24);
  if (typeof days !== 'number' || !(days > 0)) return false;
  if (state.durationSource) return true;
  return days !== 0.1 && days >= min;
}

/** The designer's canvas element. The pop rides the designer's own template, so
 *  the canvas is found from the pop when there is one; a caller (or a test)
 *  that has no pop element still resolves it from the shell, because the
 *  route/cache rows read canvas-local state (`canvasEl._tdRoute`). */
function _tdTriggersCanvasEl(pop) {
  try {
    if (pop && typeof pop.closest === 'function') {
      var own = pop.closest('#shell-canvas');
      if (own) return own;
    }
  } catch (_) { /* not a real element — fall through */ }
  try {
    if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      // Two spellings on purpose: the workspace shell's canvas, and the legacy
      // designer canvas id — the same pair the flash/summary seams resolve.
      return document.getElementById('shell-canvas') || document.getElementById('td-canvas');
    }
  } catch (_) { /* no DOM */ }
  return null;
}

/** The trip's route RECORD: the canvas-local applied handle first (the same
 *  observable the map card, the conditions bbox and the WHERE peek read), else
 *  the state's own route — never a second resolution rule. */
function _tdTriggersRouteRecord(canvasEl, state) {
  if (canvasEl && canvasEl._tdRoute) return canvasEl._tdRoute;
  if (state && state.route && typeof state.route === 'object') return state.route;
  return null;
}

/** Turn-by-turn step count through the SHARED flattening seam
 *  (RouteUiHelpers.routeSteps). 0 is the honest answer for a route that was
 *  never calculated — the same answer the detail surfaces hide for. */
function _tdTriggersStepCount(route) {
  if (!route) return 0;
  try {
    var RU = (typeof window !== 'undefined' && window.RouteUiHelpers) || null;
    if (!RU || typeof RU.routeSteps !== 'function') return 0;
    var steps = RU.routeSteps(route);
    return Array.isArray(steps) ? steps.length : 0;
  } catch (_) { return 0; }
}

/** The ONE measured offline/cache summary — offline.mjs owns the reading (the
 *  AppCache entry for the trip's own forecast location + the remembered service
 *  worker tile coverage), so a trigger row can never disagree with the Offline
 *  & freshness card about the same trip. null when that module is not loaded
 *  (partial bootstrap) → no cache rows rather than invented ones. */
function _tdTriggersCache(state, canvasEl) {
  var fn = (typeof globalThis !== 'undefined' && typeof globalThis.tdOfflineCacheSummary === 'function')
    ? globalThis.tdOfflineCacheSummary : null;
  if (!fn) return null;
  try { return fn(state, canvasEl); } catch (_) { return null; }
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
 * (What → When → Details → Live conditions → Offline cache → Hazards → Route).
 *
 * @param {object} state — designer state (tdGetState()), optional
 * @param {Array}  risks — pre-derived advisory rows (tdEnvDeriveRisks);
 *                         passed in so the caller pays for that derivation once
 * @param {Element} canvasEl — the designer canvas (route handle + trip area),
 *                         optional; resolved from the pop when omitted
 */
globalThis.tdBuildTripTriggers = function tdBuildTripTriggers(state, risks, canvasEl) {
  var out = [];
  if (!state) state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (!state) return out;
  if (!canvasEl) canvasEl = _tdTriggersCanvasEl(null);

  // A trip that does not exist yet reports NOTHING. The gear / journal / route
  // rows below are unconditional (they describe the trip's setup, not a value
  // the user typed), so without this gate a designer the user just opened
  // would list "Gear pack on · 0 items / No route loaded" as if a trip were in
  // progress — and the empty state could never be reached.
  var started = !!(state.origin || state.destination || state.activity
    || state.startDate || state.routeId);
  if (!started) return out;

  if (state.activity) {
    var label = (typeof tdActivityLabelI18n === 'function')
      ? tdActivityLabelI18n(state.activity)
      : ((typeof tdActivityChipLabel === 'function') ? tdActivityChipLabel(state.activity) : state.activity);
    out.push({
      icon: tdActivityGlyph(state.activity),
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
  // duration (the distance to tomorrow's sunrise) and a multi-day plan is a
  // different shape again, so the number alone can never answer which row
  // applies. The vocabulary comes from tdDurationTypeInfo — the SAME ladder the
  // When pill, the summary row and the section peek read — never a private
  // threshold: only the overnight marker used to be read here, so a 3-day plan
  // reported itself as a quick trip and the two multi-day shapes the user
  // actually picks never appeared at all.
  if (_tdTriggersDurationSet(state)) {
    var pitchOn = (typeof tdIsPluginEnabled === 'function') && tdIsPluginEnabled('pitch');
    var typeInfo = (typeof tdDurationTypeInfo === 'function')
      ? tdDurationTypeInfo(state.durationDays, state.durationSource) : null;
    var durDays = state.durationDays;
    if (state.durationSource === 'overnight') {
      out.push({
        icon: '⛺',
        label: pitchOn
          ? tdI18nText('designer.triggers.overnightPitch', 'Overnight trip — Pitch Guide active')
          : tdI18nText('designer.triggers.overnight', 'Overnight trip'),
      });
    } else if (durDays > 1) {
      // The multi-day family (2-Day / Multi-Day / Extended): the type label
      // states the shape, the tail the length when that label does not already
      // count it, and the Pitch Guide is named exactly the way the overnight
      // row names it (a camp is a camp).
      var multiType = (typeInfo && typeInfo.label)
        || tdI18nText('designer.triggers.multiDayType', 'Multi-day trip');
      var multiTail = (typeInfo && typeInfo.statesLength)
        ? ''
        : ' \u00B7 ' + ((typeof tdFormatDuration === 'function')
            ? tdFormatDuration(durDays) : (durDays + 'd'));
      out.push({
        icon: (typeInfo && typeInfo.icon) || '\u{1F3D4}\uFE0F',
        label: pitchOn
          ? tdI18nFmt('designer.triggers.multiDayPitch', '{type}{length} — Pitch Guide active',
              { type: multiType, length: multiTail })
          : tdI18nFmt('designer.triggers.multiDay', '{type}{length}',
              { type: multiType, length: multiTail }),
      });
    } else if (durDays >= 1) {
      out.push({
        icon: (typeInfo && typeInfo.icon) || '\u{1F97E}',
        label: tdI18nText('designer.triggers.dayTrip', 'Day trip — no pitch guide'),
      });
    } else {
      out.push({
        icon: '\u26A1',
        label: tdI18nText('designer.triggers.quick', 'Quick trip — no pitch guide'),
      });
    }
  }

  var gearOn = (typeof tdIsPluginEnabled === 'function') && tdIsPluginEnabled('gearManager');
  var packed = gearOn ? _tdTriggersPackedCount() : 0;
  // USER REQUEST: hide "Gear pack on · 0 items" from this strip. An EMPTY pack is
  // not a fact about the trip — it is the absence of one — so the row only says
  // something once there is something to say. `Gear pack off` still renders: that
  // is a toggle the user deliberately set, which the strip has to report.
  if (!gearOn || packed > 0) {
    out.push({
      icon: '🎒',
      label: gearOn
        ? tdI18nFmt('designer.triggers.gearOn', 'Gear pack on · {n} items', { n: packed })
        : tdI18nText('designer.triggers.gearOff', 'Gear pack off'),
    });
  }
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

  // ── Offline / cache rows (user request: "show if offline/cached for forecast
  // and or maps") ────────────────────────────────────────────────────────────
  // MEASURED, never inferred: the summary comes from the Offline & freshness
  // card's own seam (js/offline-readiness.mjs — the AppCache entry for the
  // trip's forecast location and the service worker's tile coverage), so the pop
  // and the card can never state two different truths about one trip. A state
  // that is 'off' (the relevant plugin is off, or offline support is) reports
  // NO row at all — the user asked for these rows only while the capability
  // exists — and an unmeasured map area reports nothing rather than claiming
  // "not cached" (tdFillTriggersPop takes the reading and re-fills).
  var cache = _tdTriggersCache(state, canvasEl);
  if (cache && cache.support) {
    if (cache.forecast === 'saved' || cache.forecast === 'outdated' || cache.forecast === 'none') {
      var fcState = cache.forecast;
      out.push({
        icon: fcState === 'none' ? '\u{1F4F4}' : '\u{1F4F6}',
        label: fcState === 'saved'
          ? tdI18nText('designer.triggers.forecastCached', 'Forecast cached — available offline')
          : (fcState === 'outdated'
              ? tdI18nText('designer.triggers.forecastOutdated', 'Cached forecast is outdated')
              : tdI18nText('designer.triggers.forecastMissing', 'Forecast not cached — needs signal')),
      });
    }
    if (cache.map === 'ready' || cache.map === 'partial' || cache.map === 'missing') {
      out.push({
        icon: '\u{1F4BE}',
        label: cache.map === 'ready'
          ? tdI18nText('designer.triggers.mapCached', 'Map area cached — available offline')
          : (cache.map === 'partial'
              ? tdI18nText('designer.triggers.mapPartial', 'Map area partly cached')
              : tdI18nText('designer.triggers.mapMissing', 'Map area not cached yet')),
      });
    }
  }

  // Hazard severity from the designer's own risk seam (tdEnvDeriveRisks —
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
      icon: '\u{1F6A9}',
      label: tdI18nFmt('designer.triggers.hazards', '{high} high · {med} med hazards', { high: highCnt, med: medCnt }),
    });
  }

  // ── Route: loaded AND whether it carries turn-by-turn steps ────────────────
  // The applied handle is what "a route is loaded" means everywhere else in the
  // designer (see flash.mjs), and the step count comes from the shared flattening
  // seam, so the row answers the user's real question — "was this route
  // CALCULATED?" — instead of only "is something attached?".
  var routeRecord = _tdTriggersRouteRecord(canvasEl, state);
  var stepCount = _tdTriggersStepCount(routeRecord);
  var routeLoaded = !!(state.routeId || routeRecord || (state.route && state.route.waypoints));
  if (!routeLoaded) {
    out.push({
      icon: '\u{1F5FA}\uFE0F',
      label: tdI18nText('designer.triggers.routeOff', 'No route loaded'),
    });
  } else if (stepCount > 0) {
    out.push({
      icon: '\u{1F30D}',
      label: tdI18nFmt('designer.triggers.routeSteps', 'Route calculated · {n} steps', { n: stepCount }),
    });
  } else if (routeRecord) {
    // A route IS attached but nobody calculated it: the honest answer, and the
    // one that keeps the plain "Route loaded" below for the association-only
    // case (a library route id, whose own steps live on the library record).
    out.push({
      icon: '\u{1F30D}',
      label: tdI18nText('designer.triggers.routeNoSteps', 'Route loaded — no turn-by-turn steps'),
    });
  } else {
    out.push({
      icon: '\u{1F30D}',
      label: tdI18nText('designer.triggers.routeOn', 'Route loaded'),
    });
  }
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
  var canvasEl = _tdTriggersCanvasEl(pop);
  var items = tdBuildTripTriggers(state, risks, canvasEl);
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

  // The map row's coverage reading is TAKEN by the offline card (async, once per
  // area). Opening the pop therefore asks that same seam for ONE reading when the
  // area has not been measured yet, then re-fills — so the row answers with the
  // measured state instead of staying silent for an area the card has not looked
  // at. Only a reading that actually LANDED re-fills (a missing seam keeps
  // 'unknown' and must not loop), and a pop the user already closed is left
  // alone.
  var cache = _tdTriggersCache(state, canvasEl);
  var probe = (typeof globalThis !== 'undefined' && typeof globalThis.tdProbeOfflineMapArea === 'function')
    ? globalThis.tdProbeOfflineMapArea : null;
  if (cache && cache.support && cache.bbox && cache.map === 'unknown' && probe
      && !pop._tdTriggersProbed
      && typeof pop.closest === 'function' && canvasEl) {
    // One reading per pop element: the offline card measures the area again on
    // every state change, so a second look at the pop never has to pay for a
    // second probe — and a one-shot can never re-enter itself.
    pop._tdTriggersProbed = true;
    Promise.resolve(probe(canvasEl)).then(function (measured) {
      if (!measured || pop.hidden) return;
      try { tdFillTriggersPop(pop, state, risks); } catch (_) { /* best-effort */ }
    });
  }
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

/* ── Details section: the condition pills ────────────────────────────────
 *
 * The Details section now shows the SAME condition pills the gear
 * checklist's forecast strip shows (user request), so the user can see what
 * will drive the pack BEFORE opening the pack.
 *
 * It renders from `GearKit.triggerBadges` / `GearKit.triggerBadgesHtml` — the
 * one owner of the thresholds, the icon set, the colour grading and the order
 * (Min → Activity → Max → triggers). A second copy of those rules here is
 * exactly how the two strips would come to disagree about what counts as
 * "Cold" or whether a 33 °C day drops the Max Temp pill.
 *
 * The DESIGNER's own activity pill rides alongside, because `triggerBadges`
 * deliberately does not know about the trip's activity (the gear pack adds it
 * separately for the same reason).
 *
 * No weather read yet? The shape-only pills (Overnight / Not overnight / Quick
 * Trip) still fire — they are facts about the plan, not the forecast — and the
 * strip says so with its own empty-state rather than rendering an empty box.
 */
// Is the weather plugin on? The designer's forecast pills are a WEATHER
// surface, so with the plugin off the strip must keep only the plan-shape
// facts about the trip (user report 2026-11: Min/Max/Rainy kept rendering for
// a feature the user had switched off). Resolved through the same seams every
// other plugin gate uses, and failing OPEN (true) when no seam is available —
// a missing bridge must not silently delete a working strip.
function _tdWeatherPluginOn() {
  try {
    if (typeof window !== 'undefined') {
      if (typeof window._isPluginEnabled === 'function') return !!window._isPluginEnabled('weather');
      if (typeof window.globalIsPluginEnabled === 'function') return !!window.globalIsPluginEnabled('weather');
      if (window.localStorage) return window.localStorage.getItem('plugin_weather') !== 'false';
    }
  } catch (_) {}
  return true;
}

globalThis.tdRefreshDetailConditions = function tdRefreshDetailConditions(rootEl, state, weather) {
  if (!rootEl || typeof rootEl.querySelector !== 'function') return;
  var strip = rootEl.querySelector('#td-detail-conditions');
  if (!strip) return;
  if (!state) state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (!state) return;

  var esc = (typeof tdEscapeHtml === 'function') ? tdEscapeHtml : function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var gk = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;

  // ONE pill row for the whole strip: the trip's TRIGGERS first (what is
  // driving the trip — activity, intensity, pack, journal, hazards, route),
  // then the CONDITION pills (what the weather does to it). Both are the
  // canonical .td-fc-pill component, so the strip reads as one band and the
  // triggers are PILLS rather than row-style list items (user request: "show
  // them as pills, and add them to #td-detail-conditions").
  var html = '';

  // Triggers reuse `tdBuildTripTriggers` — the SAME pure builder the ✨ Triggers
  // popover renders — so the strip and the pop can never disagree about what is
  // driving the trip. The hazard row is part of that answer, and the builder
  // only counts hazards from a risk list it is HANDED (it never derives one),
  // so this pass derives it exactly as the pop's open does: otherwise the strip
  // silently dropped the "N high · M med hazards" pill the pop shows. Labels
  // are user-facing text (a custom activity name, an origin), so they are
  // escaped here — in the visible label AND in the title, which is why the pill
  // can ellipsize a long row without losing it (the title used to be the raw
  // label, so a label carrying a quote truncated the tag it sat in).
  // The hazard row counts the SAME risk list the Conditions card shows, so it
  // takes the card's own weather payload when the caller hands one over. A
  // `null` payload here made the strip derive risks without the forecast the
  // card above it was showing.
  var _wxIn = (weather && typeof weather === 'object') ? weather : {};
  var risks = null;
  if (typeof tdEnvDeriveRisks === 'function') {
    try { risks = tdEnvDeriveRisks(state, _wxIn.wx || null); } catch (_) { risks = null; }
  }
  var triggers = (typeof tdBuildTripTriggers === 'function')
    ? tdBuildTripTriggers(state, risks, _tdTriggersCanvasEl(strip))
    : null;
  if (triggers && triggers.length) {
    for (var t = 0; t < triggers.length; t++) {
      var trig = triggers[t] || {};
      html += '<div class="td-fc-pill td-fc-pill--trigger" title="' + esc(trig.label) + '">'
        + '<span class="td-fc-ico" aria-hidden="true">' + esc(trig.icon) + '</span>'
        + '<span class="td-fc-l">' + esc(trig.label) + '</span>'
        + '</div>';
    }
  }

  // Conditions render through `GearKit.triggerBadgesHtml` when it has loaded —
  // the ONE owner of the thresholds, the colour grading and the order — and the
  // local pill set when it has not (so the strip is still correct on the pass
  // before GearKit arrives). Either way they render: GearKit's absence must not
  // silently drop the triggers above it. The pill set is already escaped by its
  // owner (tdComputeDetailConditionPills), which is why these interpolation
  // points — like GearKit's own renderer — take it as-is. That contract is also
  // why the owner hands a pill's VALUE over as renderable text rather than as an
  // entity: esc() turns a '&' into '&amp;', so an "&le; 6 h" value reached the
  // DOM as the five literal characters "&le;" (user report: the Quick Trip pill
  // read "&le; 6 h"). The ≤ character is written literally, in the owner below.
  var pills = (typeof tdComputeDetailConditionPills === 'function')
    ? tdComputeDetailConditionPills(state, _wxIn)
    : null;
  if (gk && typeof gk.triggerBadgesHtml === 'function') {
    html += gk.triggerBadgesHtml(pills, 'td-fc');
  } else if (pills && pills.length) {
    for (var i = 0; i < pills.length; i++) {
      var b = pills[i] || {};
      var tint = b.color ? ' style="background:' + tdHexToRgba(b.color, 0.10) + ';border-color:' + tdHexToRgba(b.color, 0.30) + ';"' : '';
      var vStyle = b.color ? ' style="color:' + esc(b.color) + ';"' : '';
      html += '<div class="td-fc-pill"' + tint + '>'
        + '<span class="td-fc-ico" aria-hidden="true">' + b.icon + '</span>'
        + '<span class="td-fc-l">' + b.label + '</span>'
        + (b.value ? '<span class="td-fc-v"' + vStyle + '>' + b.value + '</span>' : '')
        + '</div>';
    }
  }

  // Nothing to state (no triggers, no conditions) → an EMPTY container, so
  // #td-detail-conditions collapses through `.td-fc-strip:empty` instead of
  // rendering an empty box.
  // Collapse like the gear pack's mini band (user request): a long pill row
  // buries the weather pills under the triggers. Keep the first four and put
  // the rest behind one "+N" toggle; the collapsed flag rides the strip so a
  // repaint is the only thing that resets it.
  var TD_FC_VISIBLE = 4;
  var _fcSeen = 0;
  var _fcMore = 0;
  html = html.replace(/<div class="td-fc-pill/g, function (m) {
    _fcSeen++;
    if (_fcSeen <= TD_FC_VISIBLE) return m;
    _fcMore++;
    return '<div data-td-fc-extra="1" class="td-fc-pill';
  });
  var _fcT = function (key, fallback, n) {
    var s = fallback;
    try {
      if (typeof window !== 'undefined' && typeof window.globalT === 'function') s = window.globalT(key, fallback) || fallback;
    } catch (_) {}
    return String(s).replace(/\{n\}/g, String(n));
  };
  var _fcToggle = _fcMore > 0
    ? '<button type="button" class="td-fc-toggle" data-td-fc-toggle data-td-fc-more="' + _fcMore + '"'
      + ' aria-expanded="false" title="' + esc(_fcT('designer.details.moreConditions', 'Show {n} more conditions', _fcMore)) + '"'
      + ' aria-label="' + esc(_fcT('designer.details.moreConditions', 'Show {n} more conditions', _fcMore)) + '">'
      + '<span class="td-fc-toggle-n">+' + _fcMore + '</span>'
      + '<span class="td-fc-chev" aria-hidden="true">▾</span></button>'
    : '';
  strip.innerHTML = html
    ? '<div class="td-fc-strip"' + (_fcMore > 0 ? ' data-td-fc-collapsed="1"' : '') + '>' + html + _fcToggle + '</div>'
    : '';
  // ONE delegated listener for every repaint's toggle (module-scoped, bound
  // once): the strip is rebuilt on each refresh, so a per-node handler would
  // be re-bound or lost.
  if (_fcMore > 0 && !_tdDetailConditionsToggleBound
    && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    _tdDetailConditionsToggleBound = true;
    document.addEventListener('click', function (e) {
      var btn = e && e.target && e.target.closest ? e.target.closest('[data-td-fc-toggle]') : null;
      if (!btn || !btn.parentNode) return;
      var wrap = btn.parentNode;
      var nowCollapsed = wrap.getAttribute('data-td-fc-collapsed') === '1';
      wrap.setAttribute('data-td-fc-collapsed', nowCollapsed ? '0' : '1');
      btn.setAttribute('aria-expanded', nowCollapsed ? 'true' : 'false');
      var num = btn.querySelector ? btn.querySelector('.td-fc-toggle-n') : null;
      if (num) num.textContent = nowCollapsed ? '\u2212' : '+' + (btn.getAttribute('data-td-fc-more') || '');
      btn.setAttribute('aria-label', nowCollapsed
        ? _fcT('designer.details.fewerConditions', 'Show fewer conditions', 0)
        : _fcT('designer.details.moreConditions', 'Show {n} more conditions', btn.getAttribute('data-td-fc-more') || ''));
      btn.setAttribute('title', btn.getAttribute('aria-label'));
    });
  }
  // The strip's TITLE is part of the same statement, so it lives and dies with
  // it: the block that holds the label + the strip hides while the strip is
  // empty (user request: a title label over the strip). Toggled HERE because
  // this function is the one writer of the strip's contents — a second place
  // deciding whether the band has anything to say is a second place to be
  // wrong.
  var block = strip.parentNode;
  if (block && block.classList && block.classList.contains('td-detail-cond-block')) {
    block.hidden = !html;
  }
  // The strip reads data that lands AFTER it paints — the forecast fetch and
  // the ASYNC trip envelope — and the render pipeline only re-runs this
  // function when the Conditions card repaints. Without this, a trip whose
  // envelope resolved a moment after mount kept a weather-less strip until the
  // user edited something (user report 2026-10-18). Bound once, on the same
  // announcements every other weather reader already listens to.
  _tdWireDetailConditionsSync();
};

// Repaint the strip when a weather source announces a change. One binding,
// module-scoped (never a window global), and the handler resolves the strip at
// EVENT time: a re-mount replaces the element, so a captured reference would
// paint a detached node.
var _tdDetailConditionsSyncBound = false;
var _tdDetailConditionsToggleBound = false;
function _tdWireDetailConditionsSync() {
  if (_tdDetailConditionsSyncBound) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  _tdDetailConditionsSyncBound = true;
  var handler = function () {
    if (typeof document === 'undefined' || !document.getElementById) return;
    var strip = document.getElementById('td-detail-conditions');
    if (!strip || strip.isConnected === false) return;
    if (typeof tdRefreshDetailConditions !== 'function') return;
    // Hand over the payload that just landed as the state's weather, so the
    // hazard pill is derived from the reading the strip is about to state
    // rather than from a null payload (the same argument the card pipeline
    // makes when it passes its own read).
    var wxNow = (typeof window !== 'undefined') ? window.__tdLastWeatherData : null;
    try {
      tdRefreshDetailConditions(document, null, wxNow ? { wx: wxNow } : null);
    } catch (_) { /* best-effort repaint */ }
  };
  var events = ['td:weather-updated', 'weather:updated', 'td:trip-envelope-updated'];
  for (var i = 0; i < events.length; i++) {
    try { window.addEventListener(events[i], handler); } catch (_) { /* one missing event never silences the rest */ }
  }
}

/**
 * Analyse the trip's live weather (when it exists) into the canonical pill set
 * the condition strip paints — the same set the gear checklist's forecast
 * strip renders, so the designer's Details row cannot disagree with the pack
 * about what counts as Cold / Rainy / Windy / UV.
 *
 * Pure over `(state)` — no DOM, no network, no side effects. Returns an empty
 * array when the trip has no weather read in hand, so the strip falls back to
 * its shape-only pills (Overnight / Not overnight / Quick Trip) and the
 * designer's own Activity pill rather than rendering an empty box.
 */
globalThis.tdComputeDetailConditionPills = function tdComputeDetailConditionPills(state, weather) {
  if (!state || typeof state !== 'object') return [];
  var _wxIn = (weather && typeof weather === 'object') ? weather : {};
  // The card's unified CURRENT reading (temp/feel/wind/rain/uvi + condition),
  // handed over by the render pipeline that computed it. When present it is the
  // reading the strip falls back to — never a second read of the same weather.
  var _cardWxAll = (weather && weather.wxAll && typeof weather.wxAll === 'object')
    ? weather.wxAll : null;

  var pills = [];
  var esc = (typeof tdEscapeHtml === 'function') ? tdEscapeHtml : function (s) {
    return String(s == null ? '' : s);
  };

  var durationDays = Number(state.durationDays);
  var durationHours = Number(state.durationHours);
  var overnight = state.durationSource === 'overnight' || state.tripType === 'overnight';
  var durationHoursResolved = (!isFinite(durationHours) || durationHours <= 0) && isFinite(durationDays) && durationDays > 0
    ? durationDays * 24
    : durationHours;
  var quick = isFinite(durationHoursResolved) && durationHoursResolved > 0 && durationHoursResolved <= 6;
  var nights = Math.max(1, Math.ceil(isFinite(durationDays) && durationDays > 0 ? durationDays : 1) - 1);

  // Plan-shape pills first — these are facts about the trip, not about the
  // forecast, so they fire even when the trip has no weather yet. They are the
  // same shape inputs the gear pack feeds from the trip for the same reason.
  if (overnight) {
    pills.push({
      icon: '&#127769;',
      label: esc((typeof tdI18nText === 'function')
        ? tdI18nText('designer.conditions.overnight', 'Overnight')
        : 'Overnight'),
      value: esc(nights + (nights === 1 ? ' night' : ' nights')),
      color: '#c4b5fd'
    });
  }
  if (quick) {
    pills.push({
      icon: '&#9889;',
      label: esc((typeof tdI18nText === 'function')
        ? tdI18nText('designer.conditions.quickTrip', 'Quick Trip')
        : 'Quick Trip'),
      // Literal ≤ (U+2264), never the "&le;" entity: this value is handed to a
      // renderer that inserts it as markup (GearKit.triggerBadgesHtml), and
      // esc() would escape the '&' into '&amp;le;' — printing "&le; 6 h"
      // verbatim instead of "≤ 6 h" (user report).
      value: esc('\u2264 6 h'),
      color: '#67e8f9'
    });
  }
  if (!overnight) {
    pills.push({
      icon: '&#9728;&#65039;',
      label: esc((typeof tdI18nText === 'function')
        ? tdI18nText('designer.conditions.notOvernight', 'Not overnight')
        : 'Not overnight'),
      value: '',
      color: '#fbbf24'
    });
  }
  // Everything below this line describes the FORECAST, not the plan. With the
  // weather plugin off the strip keeps the shape pills above and stops: the
  // app is no longer fetching a forecast, so stating Min/Max/Rainy would be
  // reporting a plugin the user switched off (user report 2026-11).
  if (!_tdWeatherPluginOn()) return pills;

  // Live weather — the forecast arrives on the Active Trip, so the designer has
  // no weather of its own. Read the SAME service the Active Trip side panel uses
  // and stay silent when there is nothing cached yet, because a strip that claims
  // Cold / Rainy / Windy / UV about a trip nobody measured is the bug this is
  // closing (user report: condition pills showed on a trip with no forecast).
  // Live weather — the SAME payload and the SAME SCOPE the Conditions card
  // states. `window.__tdLastWeatherData` is the payload that card was rendered
  // from, and tdEnvScopeAggregate resolves NOW / one day / the trip window / a
  // window inside one calendar day exactly as its banner does.
  //
  // This used to read `getWeatherData().current` directly: ONE live
  // observation, unrelated to the trip's day, which printed Min 19 / Max 20
  // under a banner that said 12–19 — and the pills never moved when the day
  // chip or the start date changed, because a current reading depends on
  // neither (user report 2026-10-18).
  var ws = (typeof window !== 'undefined')
    ? (window.__tdWeatherService || window.WeatherInteractor || null)
    : null;
  // A payload that states NEITHER a current reading NOR any day cannot describe
  // this trip: it is a pending or other-place payload. Choosing it anyway
  // blanked every weather pill on the strip — Min/Max, Windy, Rainy all gone
  // while the triggers stayed (user report 2026-10-18, right after the range was
  // fixed). `__tdLastWeatherData` is preferred because the banner reads it, but
  // the weather service's own answer for the selected place is still a valid
  // source when that global is not yet (or not usefully) filled.
  // ONE normaliser for the two shapes this seam is handed, because they are
  // different contracts with the same job:
  //   • the CONDITIONS CARD hands `{ current, days }` (its own resolved read);
  //   • `window.__tdLastWeatherData` is the DESIGNER's seam and it is FLAT —
  //     tdMapWeatherToPreviewShape() puts temp / wind / rain / uvi at the top
  //     level and sets `days` to null when the provider stated no day rows.
  // Accepting only the shaped one rejected every payload the designer itself
  // publishes, so Min Temp, Max Temp, Windy and Rainy vanished from the strip
  // while the gear pack beside it stated 16° / 20° / 17 km/h / 100% (user
  // report 2026-10-18). A flat payload is LIFTED into the shaped form —
  // including tempMin/tempMax, the band the pack reads — instead of growing a
  // second copy of the metric rules below.
  // A payload must be able to STATE something. "Has a current object" is not the
  // same question as "can answer with a number": a pending or other-place
  // payload arrives as `{ current: {}, days: [] }` / `{ current: { temp: null } }`,
  // and accepting it by shape alone made it the answer, blanked every weather
  // pill, and — because it counted as a source — stopped the chain before the
  // payloads that COULD answer (user report 2026-10-18: Min/Max/Windy/Rainy gone
  // while the gear pack beside it stated 16°/20°/17 km/h/100%). `num` is the one
  // question every metric below asks, so it is the one the shape test asks too.
  var _wxNum = function (v) {
    var n = (typeof v === 'number') ? v : parseFloat(v);
    return (typeof n === 'number' && isFinite(n)) ? n : null;
  };
  var _wxStatesReading = function (c) {
    if (!c || typeof c !== 'object') return false;
    return _wxNum(c.temp) !== null || _wxNum(c.tempMin) !== null || _wxNum(c.tempMax) !== null
      || _wxNum(c.wind) !== null || _wxNum(c.rain) !== null || _wxNum(c.uvi) !== null
      || _wxNum(c.feel) !== null || _wxNum(c.feelsLike) !== null;
  };
  var _wxShaped = function (p) {
    if (!p || typeof p !== 'object') return null;
    // A shaped payload with usable DAY rows can answer through the scope
    // aggregates even when its current block is empty.
    var shaped = (p.current && typeof p.current === 'object');
    var flatTemp = _wxNum(p.temp) !== null || _wxNum(p.tempMin) !== null || _wxNum(p.tempMax) !== null;
    var flatOther = _wxNum(p.wind) !== null || _wxNum(p.rain) !== null || _wxNum(p.uvi) !== null;
    var hasDays = Array.isArray(p.days) && p.days.length > 0;
    if (shaped) {
      return (_wxStatesReading(p.current) || hasDays) ? p : null;
    }
    if (hasDays) return p;
    if (!flatTemp && !flatOther) return null;
    return {
      current: {
        temp: _wxNum(p.temp),
        tempMin: _wxNum(p.tempMin),
        tempMax: _wxNum(p.tempMax),
        feel: _wxNum(p.feel),
        wind: p.wind,
        rain: p.rain,
        uvi: p.uvi,
        condition: p.condition,
      },
      days: [],
    };
  };

  // ONE candidate source -> the weather pills it can state. The order of the
  // sources is decided by the driver below; this function never looks at a
  // second one, so "which reading is this" stays answerable in one place.
  var _weatherPillsFor = function (wx) {
  var out = [];
  var cur = (wx && wx.current && typeof wx.current === 'object') ? wx.current : null;
  // The card's unified reading is a complete answer with no payload at all: the
  // banner states it, so a source-less call still answers from it.
  var _allOkay = !!(_cardWxAll && _wxNum(_cardWxAll.temp) !== null);
  if (!wx && !_allOkay) return out;

  // The scope's own figures. wxAll is the card's fallback when a payload
  // carries no per-day numbers, so hand the scope resolver that same shape.
  var _wxAllShim = _cardWxAll
    || (cur ? { temp: (typeof cur.temp === 'number' ? cur.temp : null) } : null);
  // Single reading used for the metrics the aggregates do not state (feel-like,
  // UV) and as the wind/rain fallback: the card's unified reading when it was
  // handed over, else the payload's own current block.
  var _all = _cardWxAll || cur;
  // TRIP scope, always: these pills answer "what will the trip be like?", not
  // "what is it like at the moment the card is pointed at". Asking for the
  // card's own scope made the strip re-describe a NOW tap — the live reading,
  // and no range at all — while the gear pack beside it stated the trip's band
  // (user request 2026-10-18: "the min and max temp (and the rest of the pills)
  // should be related to the whole trip, not just NOW").
  var _scope = (typeof globalThis.tdEnvScopeAggregate === 'function')
    ? globalThis.tdEnvScopeAggregate(state, wx, _wxAllShim, { tripScope: true })
    : null;
  var _agg = _scope ? _scope.scopeAgg : null;
  var _sub = _scope ? _scope.subDayAgg : null;
  var _curNum = function (value) {
    return (typeof value === 'number' && isFinite(value)) ? value : NaN;
  };

  // Coldest / warmest of the SCOPE (never of one arbitrary moment), in the
  // SAME precedence the banner uses: window or day aggregate, then the
  // window-inside-one-day aggregate, then the single current reading.
  var tempLow = (_agg && typeof _agg.lo === 'number') ? _agg.lo
    : (_sub && typeof _sub.tempMin === 'number') ? _sub.tempMin
    : (cur ? _curNum(cur.tempMin) : NaN);
  if (!isFinite(tempLow) && cur) tempLow = _curNum(cur.temp);
  if (!isFinite(tempLow) && _all) tempLow = _curNum(_all.temp);
  var tempHigh = (_agg && typeof _agg.hi === 'number') ? _agg.hi
    : (_sub && typeof _sub.tempMax === 'number') ? _sub.tempMax
    : (cur ? _curNum(cur.tempMax) : NaN);
  if (!isFinite(tempHigh) && cur) tempHigh = _curNum(cur.temp);
  // NOW scope (and any payload without a current block): the card states its own
  // single reading as the banner value, so the pills state that same reading.
  if (!isFinite(tempHigh) && _all) tempHigh = _curNum(_all.temp);
  // Wind and rain are the scope's PEAK (the hazard question the pills ask).
  var wind = (_agg && typeof _agg.windHi === 'number') ? _agg.windHi
    : (_all ? parseFloat(_all.wind || _all.windSpeed || '') : NaN);
  var rain = (_agg && typeof _agg.rainHi === 'number') ? _agg.rainHi
    : (_all ? parseFloat(_all.rain || _all.pop || '') : NaN);
  // Feels-like: the SCOPE's coldest (window aggregate, then the window's own
  // hours) before the single current reading — the Cold / Very Cold pills are
  // claims about the trip, so a warm moment must not hide the cold dawn.
  var feel = (_agg && typeof _agg.feelLo === 'number') ? _agg.feelLo
    : ((_sub && typeof _sub.feel === 'number') ? _sub.feel
      : ((_all && isFinite(_curNum(_all.feel))) ? _curNum(_all.feel)
        : ((_all && isFinite(_curNum(_all.feelsLike))) ? _curNum(_all.feelsLike) : NaN)));
  // UV: the scope's worst index, then the scope's own slots, then the reading.
  // `_sub.uvi` is 0 when no in-window slot stated one, which never fires the pill.
  var uvi = (_agg && typeof _agg.uviHi === 'number') ? _agg.uviHi
    : ((_sub && typeof _sub.uvi === 'number') ? _sub.uvi
      : (_all ? parseFloat(_all.uvi || '') : NaN));

  var _gkTh = (typeof window !== 'undefined' && window.GearKit
    && typeof window.GearKit.triggerThresholds === 'function') ? window.GearKit : null;
  var TH = _gkTh ? _gkTh.triggerThresholds() : null;
  var coldC = TH ? TH.coldC : 0;
  var windKmh = TH ? TH.windKmh : 15;
  var rainPct = TH ? TH.rainPct : 20;

  if (isFinite(tempLow) && isFinite(tempHigh)) {
    out.push({
      icon: '&#10052;&#65039;',
      label: esc((typeof tdI18nText === 'function')
        ? tdI18nText('designer.conditions.minTemp', 'Min Temp')
        : 'Min Temp'),
      value: esc(Math.round(tempLow) + '°C'),
      color: _tdTempBadgeColor(tempLow) || '#60a5fa'
    });
    if (!(isFinite(tempHigh) && tempHigh >= (TH ? TH.hotC : 30))) {
      out.push({
        icon: '&#9728;&#65039;',
        label: esc((typeof tdI18nText === 'function')
          ? tdI18nText('designer.conditions.maxTemp', 'Max Temp')
          : 'Max Temp'),
        value: esc(Math.round(tempHigh) + '°C'),
        color: _tdTempBadgeColor(tempHigh) || '#fb923c'
      });
    }
    if (isFinite(feel) && feel <= coldC) {
      out.push({
        icon: '&#129398;',
        label: esc((typeof tdI18nText === 'function')
          ? tdI18nText('designer.conditions.cold', 'Cold')
          : 'Cold'),
        value: esc(Math.round(feel) + '°C'),
        color: _tdTempBadgeColor(feel) || '#fca5a5'
      });
    } else if (isFinite(feel) && feel < coldC - 2) {
      out.push({
        icon: '&#129482;',
        label: esc((typeof tdI18nText === 'function')
          ? tdI18nText('designer.conditions.veryCold', 'Very Cold')
          : 'Very Cold'),
        value: esc(Math.round(feel) + '°C'),
        color: _tdTempBadgeColor(feel) || '#a5b4fc'
      });
    }
  }
  if (isFinite(wind) && wind >= windKmh) {
    out.push({
      icon: '&#128168;',
      label: esc((typeof tdI18nText === 'function')
        ? tdI18nText('designer.conditions.windy', 'Windy')
        : 'Windy'),
      value: esc(Math.round(wind) + ' km/h'),
      color: '#fcd34d'
    });
  }
  if (isFinite(rain) && rain >= rainPct) {
    out.push({
      icon: '&#127783;&#65039;',
      label: esc((typeof tdI18nText === 'function')
        ? tdI18nText('designer.conditions.rainy', 'Rainy')
        : 'Rainy'),
      value: esc(Math.round(rain) + '%'),
      color: '#60a5fa'
    });
  }
  if (isFinite(uvi) && uvi >= 3) {
    out.push({
      icon: '&#128374;&#65039;',
      label: esc((typeof tdI18nText === 'function')
        ? tdI18nText('designer.conditions.uv', 'UV')
        : 'UV'),
      value: esc('UVI ' + Math.round(uvi)),
      color: '#fcd34d'
    });
  }
  return out;
  };

  // ── Which source answers ───────────────────────────────────────────────────
  // Ordered by how close each one is to what the card above states, and the
  // FIRST one that can state a reading wins. Two rules are load-bearing:
  //   • a candidate that answers is used whole (never merged with the next), so
  //     the strip still cannot quote two places in one row;
  //   • a candidate that CANNOT answer does not end the search. A pending or
  //     other-place payload used to be chosen by shape alone, blanked every
  //     weather pill and — because it counted as a source — stopped the chain
  //     before the payloads that could answer (user report 2026-10-18: the
  //     gear pack beside it stated 16°/20°/17 km/h/100% while the strip had no
  //     weather pills at all).
  // Every entry is a THUNK: the later sources must not be read at all when an
  // earlier one answers (the service read can cost a provider call on a cold
  // cache), and a payload is deduped by identity so the same object handed over
  // twice is asked once.
  var _seen = [];
  var _sources = [];
  var _consider = function (p) {
    if (!p || _seen.indexOf(p) !== -1) return;
    _seen.push(p);
    _sources.push(function () { return p; });
  };
  // 1 + 2: the card's own payload, then the seam the designer itself writes.
  _consider(_wxShaped(_wxIn.wx));
  _consider(_wxShaped((typeof window !== 'undefined') ? window.__tdLastWeatherData : null));
  // 3: the weather service's answer for the selected place — ASKED LAZILY, and
  // only from here on, because on a cold cache the call is not free.
  // 4: the card's unified reading on its own (no payload at all).
  // 5: the trip's own ENVELOPE, the route-wide band the gear pack and the Trip
  //    Score are built from (coldest low, warmest high, peak wind, peak rain).
  //    Last on purpose: an envelope covers the whole route while the card states
  //    one place, so it may only answer where nothing place-scoped could.
  _sources.push(function () {
    if (!ws || typeof ws.getWeatherData !== 'function') return null;
    try {
      return _wxShaped(ws.getWeatherData(
        (state.origin || state.originName || state.destination || '') || '',
        false,
        (state.forecastSource || 'live')
      ));
    } catch (_) { return null; }
  });
  _sources.push(function () { return null; });   // wxAll-only (see _allOkay above)
  _sources.push(function () {
    var env = (typeof window !== 'undefined' && window.__tdTripEnvelope
      && typeof window.__tdTripEnvelope === 'object') ? window.__tdTripEnvelope : null;
    // The ACTIONABLE tier when the envelope states one: far days stay in the
    // card's advisory range but are deliberately not what a pack is built for.
    var a = (env && env.actionable && typeof env.actionable === 'object') ? env.actionable : env;
    if (!a) return null;
    var lo = _wxNum(a.lo), hi = _wxNum(a.hi);
    if (lo === null && hi === null) return null;
    return {
      current: {
        temp: (hi !== null) ? hi : lo,
        tempMin: lo,
        tempMax: hi,
        wind: _wxNum(a.wind),
        rain: (_wxNum(a.rain) !== null) ? _wxNum(a.rain) : _wxNum(a.rainHi),
        uvi: null,
      },
      days: [],
    };
  });

  var weather = [];
  for (var _si = 0; _si < _sources.length && !weather.length; _si++) {
    var _src = null;
    try { _src = _sources[_si](); } catch (_) { _src = null; }
    weather = _weatherPillsFor(_src);
  }
  for (var _pi = 0; _pi < weather.length; _pi++) pills.push(weather[_pi]);
  // A payload with no `current` block is not the only possible source: the card
  // can hand over a unified reading (wxAll) that carries temp/feel/wind/rain/uvi
  // and no payload at all. That reading is a complete answer on its own — the
  // banner states it — so it must not be discarded here.


  return pills;
};

function _tdTempBadgeColor(celsius) {
  // Match the gear strip's colour grading so the two strips read the same way.
  if (celsius <= -5) return '#a5b4fc';
  if (celsius <= 2) return '#fca5a5';
  if (celsius <= 8) return '#67e8f9';
  if (celsius <= 14) return '#6ee7b7';
  if (celsius <= 20) return '#fcd34d';
  return '#fb923c';
}

/** '#06b6d4' + alpha → 'rgba(...)'. Same local helper the gear strip uses. */
function tdHexToRgba(hex, alpha) {
  var h = String(hex || '').replace('#', '');
  if (h.length !== 6) return '';
  var r = parseInt(h.substring(0, 2), 16);
  var g = parseInt(h.substring(2, 4), 16);
  var b = parseInt(h.substring(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return '';
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}
