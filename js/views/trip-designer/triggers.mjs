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
globalThis.tdRefreshDetailConditions = function tdRefreshDetailConditions(rootEl, state) {
  if (!rootEl || typeof rootEl.querySelector !== 'function') return;
  var strip = rootEl.querySelector('#td-detail-conditions');
  if (!strip) return;
  if (!state) state = (typeof tdGetState === 'function') ? tdGetState() : null;
  if (!state) return;

  var GK = (typeof window !== 'undefined' && window.GearKit) || null;
  if (!GK || typeof GK.triggerBadges !== 'function') { strip.innerHTML = ''; return; }

  var esc = (typeof tdEscapeHtml === 'function') ? tdEscapeHtml : function (s) {
    return String(s == null ? '' : s);
  };

  var durationDays = Number(state.durationDays);
  var durationHours = Number(state.durationHours);
  var overnight = state.durationSource === 'overnight' || state.tripType === 'overnight';
  var hours = (!isFinite(durationHours) || durationHours <= 0) && isFinite(durationDays) && durationDays > 0
    ? durationDays * 24
    : durationHours;
  var quick = isFinite(hours) && hours > 0 && hours <= 6;
  var nights = Math.max(1, Math.ceil(isFinite(durationDays) && durationDays > 0 ? durationDays : 1) - 1);

  // The designer has no live weather read of its own — it is the FORM, and the
  // forecast arrives on the Active Trip. So these are the plan-shape inputs the
  // gear pack feeds from the trip, and nothing else; the strip is honest that
  // it is describing the plan rather than pretending to be a forecast.
  var badges = GK.triggerBadges({}, {
    overnight: overnight,
    shapeKnown: true,
    quickTrip: quick,
    nightsText: nights + (nights === 1 ? ' night' : ' nights'),
    hasWeather: false
  });

  var html = GK.triggerBadgesHtml(badges, 'td-fc') || '';
  var act = String(state.activity || '');
  if (act && act !== 'any') {
    var custom = (act === 'custom' && state.customActivityName)
      ? String(state.customActivityName).trim() : '';
    var meta = (typeof GK.actMeta === 'function') ? GK.actMeta(act) : null;
    var icon = custom ? '&#9999;&#65039;' : ((meta && meta.icon) || '&#128205;');
    var label = custom || (meta && meta.label) || act;
    var color = (meta && meta.color) || '';
    var tint = color ? ' style="background:' + tdHexToRgba(color, 0.10) + ';border-color:' + tdHexToRgba(color, 0.30) + ';"' : '';
    var vStyle = color ? ' style="color:' + esc(color) + ';"' : '';
    html += '<div class="td-fc-pill"' + tint + '>'
      + '<span class="td-fc-ico" aria-hidden="true">' + icon + '</span>'
      + '<span class="td-fc-l">Activity</span>'
      + '<span class="td-fc-v"' + vStyle + '>' + esc(label) + '</span>'
      + '</div>';
  }

  if (!html) { strip.innerHTML = ''; return; }
  strip.innerHTML = '<div class="td-fc-strip">' + html + '</div>';
};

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
