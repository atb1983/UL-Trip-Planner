/* misc.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdArmGateHintDismiss = function tdArmGateHintDismiss(canvasEl) {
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
};

globalThis.tdSetActive = function tdSetActive(el, active, attr) {
  if (!el) return;
  attr = attr || 'pressed';
  el.classList.toggle('td-active', !!active);
  el.setAttribute('aria-' + attr, active ? 'true' : 'false');
};

globalThis.tdIsPluginEnabled = function tdIsPluginEnabled(pluginId) {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    return window.localStorage.getItem('plugin_' + pluginId) !== 'false';
  } catch (_) { return true; }
};

globalThis.tdRenumberSections = function tdRenumberSections(canvasEl) {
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
};

globalThis.tdSyncPluginSections = function tdSyncPluginSections(canvasEl, state, opts) {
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
};

globalThis.tdExtractCustomEmoji = function tdExtractCustomEmoji(name) {
  if (!name) return '✏️';
  // Match the first grapheme cluster that looks like an emoji
  // (any codepoint >= 0x1F000, or a small set of common mid-range
  // emoji blocks like ⚙️✔️✏️). Conservative — if no match, return ✏️.
  var m = String(name).match(/^([\u{1F000}-\u{1FFFF}\u{2300}-\u{27BF}]+)/u);
  return (m && m[1]) ? m[1] : '✏️';
};

globalThis.tdLayoutSpine = function tdLayoutSpine(canvasEl) {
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
};

globalThis.tdFindCanvasScroller = function tdFindCanvasScroller(canvasEl) {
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
};

globalThis.tdSyncSidebarHeight = function tdSyncSidebarHeight(canvasEl) {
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
};

globalThis.tdSyncScrollCushion = function tdSyncScrollCushion(canvasEl) {
  if (!canvasEl) return;
  var forms = canvasEl.querySelector('.td-canvas-forms');
  if (!forms || !forms.style) return;
  var m = tdFindCanvasScroller(canvasEl);
  if (!m.vh) return;
  forms.style.paddingBottom = m.vh + 'px';
};

globalThis.tdRevealMissingRequired = function tdRevealMissingRequired(canvasEl, state) {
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
};

globalThis.tdScrollToMissingSection = function tdScrollToMissingSection(first) {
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
};

globalThis.tdRoundDistanceKm = function tdRoundDistanceKm(km) {
  if (typeof km !== 'number' || !isFinite(km) || km <= 0) return km;
  return Math.max(5, Math.round(km / 5) * 5);
};

globalThis.tdIsJunkWaypointName = function tdIsJunkWaypointName(name) {
  return typeof name === 'string' && /waypoint\s*\d/i.test(name);
};

globalThis._tdPopEsc = function _tdPopEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
};

globalThis.tdReadTripHistory = function tdReadTripHistory() {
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
};

globalThis.tdComputeHaversineDistance = function tdComputeHaversineDistance(lat1, lon1, lat2, lon2) {
  var R = 6371; // Earth's mean radius in km
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

globalThis._createTdStateStore = function _createTdStateStore() {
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
};

globalThis.tdGetState = function tdGetState() {
  return tdStateStore.get();
};

globalThis.tdApplyI18n = function tdApplyI18n(rootHtml, locale) {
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
};

globalThis.tdRequiredComplete = function tdRequiredComplete(state) {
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
};

globalThis.tdAllRequiredComplete = function tdAllRequiredComplete(state) {
  return tdRequiredComplete(state) === tdGetActiveRequiredFields().length;
};

globalThis.tdWireHeader = function tdWireHeader(canvasEl) {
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

};

globalThis.tdAddExtraDestination = function tdAddExtraDestination(canvasEl) {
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
};

globalThis.tdRenumberExtraDestinations = function tdRenumberExtraDestinations(canvasEl) {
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
};

globalThis.tdWireAddStop = function tdWireAddStop(canvasEl) {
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
};

globalThis.tdWireWhere = function tdWireWhere(canvasEl) {
  if (!canvasEl) return;
  tdWireLocationPills(canvasEl);
  tdWireAddStop(canvasEl);
  tdWireRouteBar(canvasEl);
  tdAutoDetectOrigin(canvasEl);
};

globalThis.tdI18nText = function tdI18nText(key, fallback) {
  if (typeof window !== 'undefined' && window.i18nDict && window.i18nDict[key]) {
    var locale = (typeof window.__tripDesignerLocale !== 'undefined') ? window.__tripDesignerLocale : 'en';
    var entry = window.i18nDict[key];
    return (entry[locale] || entry.en) || fallback;
  }
  return fallback;
};

globalThis.tdOpenCustomPackPanel = function tdOpenCustomPackPanel(canvasEl) {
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
};

globalThis.tdCloseCustomPackPanel = function tdCloseCustomPackPanel(canvasEl) {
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
};

globalThis.tdWireCustomPackPanel = function tdWireCustomPackPanel(canvasEl) {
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
};

globalThis._tdMemberId = function _tdMemberId(m) {
  // Normalize the member id across shapes: CrewPanel members carry
  // memberId (exp-*/prt-*), legacy designer entries carried id. Name is the
  // last-resort key (self entry: '__self__' → name).
  return m.memberId || m.id || m.name;
};

globalThis._tdEsc = function _tdEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};

globalThis._tdSafeBg = function _tdSafeBg(bg) {
  if (typeof bg !== 'string') return '';
  var trimmed = bg.trim();
  if (!trimmed) return '';
  if (trimmed.indexOf('linear-gradient(') !== 0 && trimmed.indexOf('radial-gradient(') !== 0) return '';
  if (/["'\\<]/.test(trimmed)) return '';
  return trimmed;
};

globalThis.tdWireWho = function tdWireWho(canvasEl) {
  tdRenderCrewMembers(canvasEl);
};

globalThis.tdSetupAiModal = function tdSetupAiModal(canvasEl) {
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
      globalThis.tdAutoNameDisabled = false;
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
        globalThis.tdSuppressFlash = true;
        tdRefreshCompletion(el, state);
        globalThis.tdSuppressFlash = false;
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
};

globalThis.tdTodayISO = function tdTodayISO() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    + '-' + String(d.getDate()).padStart(2, '0');
};

globalThis.tdInlineHostHidden = function tdInlineHostHidden(canvasEl, id) {
  var host = canvasEl.querySelector(id);
  if (!host) return true;
  return !!(host.getAttribute && host.getAttribute('hidden') !== null);
};

globalThis.tdSetInlineHostVisible = function tdSetInlineHostVisible(canvasEl, id, visible) {
  var host = canvasEl.querySelector(id);
  if (!host) return;
  if (visible) {
    if (host.removeAttribute) host.removeAttribute('hidden');
    if (host.classList) host.classList.add('open');
  } else {
    if (host.setAttribute) host.setAttribute('hidden', '');
    if (host.classList) host.classList.remove('open');
  }
};

globalThis.tdAnchorPopoverOver = function tdAnchorPopoverOver(canvasEl, popoverId, pillId, ov) {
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
};

globalThis.tdRestoreOverlayPopover = function tdRestoreOverlayPopover(ov) {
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
};

globalThis.tdAnchorDetailPopover = function tdAnchorDetailPopover(canvasEl) {
  tdAnchorPopoverOver(canvasEl, '#td-inline-distance-picker', '#td-distance-pill', _tdDistOverlay);
};

globalThis.tdRestoreDetailPopover = function tdRestoreDetailPopover() {
  tdRestoreOverlayPopover(_tdDistOverlay);
};

globalThis.tdFocusIntoPopover = function tdFocusIntoPopover(canvasEl, hostId) {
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
};

globalThis.tdRestoreChipFocus = function tdRestoreChipFocus(canvasEl, chipSelector) {
  if (!canvasEl || typeof document === 'undefined' || !document.activeElement) return;
  var active = document.activeElement;
  var inPopover = active && typeof active.closest === 'function'
    && active.closest('.td-inline-picker');
  if (!inPopover) return;
  var chip = canvasEl.querySelector(chipSelector);
  if (chip && typeof chip.focus === 'function') {
    try { chip.focus(); } catch (_) {}
  }
};

globalThis.tdCloseDetailPopover = function tdCloseDetailPopover(canvasEl) {
  if (!canvasEl) return;
  // Restore the popover to the section FIRST so the canvas lookups below can
  // find it again; tdRestoreDetailPopover also forces the closed state.
  tdRestoreDetailPopover();
  tdSetInlineHostVisible(canvasEl, '#td-inline-distance-picker', false);
  var pill = canvasEl.querySelector('#td-distance-pill');
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', 'false');
};

globalThis.tdCloseAllInlinePopovers = function tdCloseAllInlinePopovers(canvasEl) {
  if (!canvasEl) return;
  tdCloseInlineRangePicker(canvasEl);
  tdCloseDetailPopover(canvasEl);
};

globalThis.tdOpenDetailPopover = function tdOpenDetailPopover(canvasEl) {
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
};

globalThis.tdToggleDetailPopover = function tdToggleDetailPopover(canvasEl) {
  // Portal-aware like the range toggle: the restore snapshot doubles as the
  // open/closed flag once the popover lives on <body>.
  if (_tdDistOverlay.restore || !tdInlineHostHidden(canvasEl, '#td-inline-distance-picker')) {
    tdCloseDetailPopover(canvasEl);
  } else {
    tdOpenDetailPopover(canvasEl);
  }
};

globalThis.tdWireDetailPills = function tdWireDetailPills(canvasEl) {
  if (!canvasEl) return;
  var distPill = canvasEl.querySelector('#td-distance-pill');
  if (distPill) {
    distPill.addEventListener('click', function () {
      tdToggleDetailPopover(canvasEl);
    });
  }
};

globalThis.tdWireDetails = function tdWireDetails(canvasEl) {
  if (!canvasEl) return;

  // Trip name input — update state.tripName on input
  var nameInput = canvasEl.querySelector('#td-trip-name');
  if (nameInput) {
    var state = tdGetState();
    if (state.tripName) nameInput.value = state.tripName;
    nameInput.addEventListener('input', function () {
      // User typed a name → auto-naming is allowed again (Reset suppression ends).
      globalThis.tdAutoNameDisabled = false;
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
};

globalThis.tdSetDistanceValue = function tdSetDistanceValue(canvasEl, km) {
  if (!canvasEl) return;
  if (canvasEl._tdDistanceApi && typeof canvasEl._tdDistanceApi.setValue === 'function') {
    canvasEl._tdDistanceApi.setValue(typeof km === 'number' ? km : 0);
  }
  tdRefreshDetailPillLabels(canvasEl);
};

globalThis.tdCountdownLabel = function tdCountdownLabel(iso) {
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
};

globalThis.tdEnsureDepartureTicker = function tdEnsureDepartureTicker() {
  if (tdDepartureTickerHandle !== null) return;
  if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;
  globalThis.tdDepartureTickerHandle = setInterval(function () {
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
};

globalThis.tdStopDepartureTicker = function tdStopDepartureTicker() {
  if (tdDepartureTickerHandle !== null) {
    try { clearInterval(tdDepartureTickerHandle); } catch (_) {}
    globalThis.tdDepartureTickerHandle = null;
  }
};

globalThis.tdAutoNameHasSignals = function tdAutoNameHasSignals(state) {
  if (!state) return false;
  if (state.activity) return true;
  var dest = state.destinationName || state.destination || '';
  if (dest && !tdLooksLikeCoords(dest)) return true;
  return (typeof state.durationDays === 'number' && state.durationDays !== 0.1);
};

globalThis.tdAutoGenerateTripName = function tdAutoGenerateTripName(canvasEl, state) {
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
  globalThis.tdAutoTripName = generatedName;
};

globalThis.tdResolveBadgeText = function tdResolveBadgeText(key, fallback) {
  if (typeof window === 'undefined' || !window.i18nDict) return fallback;
  try {
    const locale = (window.__tripDesignerLocale) || 'en';
    const entry = window.i18nDict[key];
    return (entry && (entry[locale] || entry.en)) || fallback;
  } catch (_) { return fallback; }
};

globalThis.tdFindScrollParent = function tdFindScrollParent(el) {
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
};

globalThis.tdIsAnchoringJump = function tdIsAnchoringJump(before, after, delta) {
  var jump = after - before;
  return jump !== 0 && Math.abs(jump + delta) <= 3;
};

globalThis.tdWireSectionHeaders = function tdWireSectionHeaders(canvasEl) {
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
};

globalThis.tdEnvSelectedLocKey = function tdEnvSelectedLocKey(state) {
  return (state && state.envForecastLoc) || 'origin';
};

globalThis.tdEnvSelectedLocLabel = function tdEnvSelectedLocLabel(state, key) {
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
};

globalThis.tdEnvLocPayload = function tdEnvLocPayload(state, key) {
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
};

globalThis.tdEnvHasForecastFor = function tdEnvHasForecastFor(state, wx) {
  if (!wx || wx.isDemo || wx.demo || typeof wx.temp !== 'number') return false;
  var fetchedKey = (typeof window !== 'undefined') ? window.__tdForecastOrigin : null;
  if (!fetchedKey) return true;
  var locPayload = tdResolveForecastLocation(state);
  var locKey = (typeof locPayload === 'string')
    ? String(locPayload).trim().toLowerCase()
    : (locPayload ? (locPayload.lat + ',' + locPayload.lon).toLowerCase() : '');
  return !!locKey && fetchedKey === locKey;
};

globalThis.tdEnvPayloadCoversSelected = function tdEnvPayloadCoversSelected(state, wx) {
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
};

globalThis.tdEnvFreshState = function tdEnvFreshState(state, wx) {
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
};

globalThis.tdEnvLocOptions = function tdEnvLocOptions(state) {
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
};

globalThis.tdEnvComputeBestTimes = function tdEnvComputeBestTimes(sun, state) {
  if (!sun || !state.startDate) return null;
  var start = new Date(state.startDate);
  var dayStart = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };
  return { depart: fmt(sun.sunrise + 15), arrive: fmt(sun.sunset - 30) };
};

globalThis.tdEnvRelativeDayLabel = function tdEnvRelativeDayLabel(iso) {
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
};

globalThis.tdEnvGradeValue = function tdEnvGradeValue(el, value, type) {
  if (!el || typeof value !== 'number') return;
  el.classList.add(type === 'temp' ? 'td-env-temp-grad' : 'td-env-wind-grad');
};

globalThis.tdEnvDeriveRisks = function tdEnvDeriveRisks(state) {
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
};

globalThis.tdToggleRisksCard = function tdToggleRisksCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-risks-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};

globalThis.tdToggleEnvCard = function tdToggleEnvCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var hdr = card.querySelector ? card.querySelector('#td-env-head-toggle') : null;
  if (hdr && typeof hdr.setAttribute === 'function') {
    hdr.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
};

globalThis.tdInspSetText = function tdInspSetText(inspRoot, bindKey, text) {
  if (!inspRoot || typeof inspRoot.querySelector !== 'function') return;
  var el = inspRoot.querySelector('[data-bind="' + bindKey + '"]');
  if (el) el.textContent = text;
};

globalThis.tdFetchRealForecast = function tdFetchRealForecast(inspRoot, state) {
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
};

globalThis.tdSetRealForecastCells = function tdSetRealForecastCells(inspRoot, data) {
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
};

globalThis.tdInspSetFakeForecast = function tdInspSetFakeForecast(inspRoot, state) {
  // Seed deterministic fake forecast from the start date + duration.
  var seed = (state.startDate || '2026-08') + '|' + (state.durationDays || 4);
  var h = tdPseudoHash(seed);
  tdInspSetText(inspRoot, 'insp-fc-high',  (12 + (h % 12)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-low',   (-6 + (h % 14)) + '°C');
  tdInspSetText(inspRoot, 'insp-fc-wind',  (5 + (h % 35)) + ' km/h');
  tdInspSetText(inspRoot, 'insp-fc-rain',  (h % 61) + '%');
  tdInspSetText(inspRoot, 'insp-fc-sunrise', tdPseudoTime(h, 0));
  tdInspSetText(inspRoot, 'insp-fc-sunset',  tdPseudoTime(h, 1));
};

globalThis.tdInspClearForecast = function tdInspClearForecast(inspRoot) {
  var cells = ['high', 'low', 'wind', 'rain', 'sunrise', 'sunset'];
  for (var i = 0; i < cells.length; i++) {
    tdInspSetText(inspRoot, 'insp-fc-' + cells[i], '—');
  }
};

globalThis.tdPseudoHash = function tdPseudoHash(s) {
  var hash = 0;
  for (var i = 0; i < s.length; i++) { hash = ((hash << 5) - hash) + s.charCodeAt(i); hash |= 0; }
  return Math.abs(hash);
};

globalThis.tdPseudoTime = function tdPseudoTime(hash, sunIndex) {
  var base = sunIndex === 0 ? 360 : 1080; // minutes from midnight: 06:00 or 18:00
  var offset = (hash % 120) - 60;          // ±60 min
  var mins = base + offset;
  var hh = Math.floor(mins / 60) % 24;
  var mm = mins % 60;
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
};

globalThis.tdI18nFmt = function tdI18nFmt(key, fallback, vars) {
  var s = tdI18nText(key, fallback);
  for (var k in vars) {
    if (Object.prototype.hasOwnProperty.call(vars, k)) {
      s = s.split('{' + k + '}').join(String(vars[k]));
    }
  }
  return s;
};

globalThis.tdClock = function tdClock(mins) {
  var h = Math.floor(mins / 60) % 24;
  var m = mins % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
};

globalThis.tdRecTipPlacement = function tdRecTipPlacement(anchorRect, tipW, tipH, vw) {
  var centerX = anchorRect.left + anchorRect.width / 2;
  var left = Math.max(tipW / 2 + 8, Math.min(centerX, vw - tipW / 2 - 8));
  var aboveTop = anchorRect.top - tipH - 8;
  if (aboveTop >= 8) {
    return { left: left, top: aboveTop, transform: 'translate(-50%, -100%)' };
  }
  return { left: left, top: anchorRect.bottom + 8, transform: 'translate(-50%, 0)' };
};

globalThis.tdPlaceRecTip = function tdPlaceRecTip(tip, anchorEl) {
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
};

globalThis.tdRemainingDaylightMinutes = function tdRemainingDaylightMinutes(sun, startDate) {
  if (!sun || !startDate) return null;
  var d = new Date(startDate);
  if (isNaN(d.getTime())) return null;
  var startMin = d.getHours() * 60 + d.getMinutes();
  return Math.max(0, sun.sunset - Math.max(startMin, sun.sunrise));
};

globalThis.tdDarknessRemainingMinutes = function tdDarknessRemainingMinutes(sun, startDate) {
  if (!sun || !startDate) return null;
  var d = new Date(startDate);
  if (isNaN(d.getTime())) return null;
  var startMin = d.getHours() * 60 + d.getMinutes();
  if (startMin < sun.sunrise) return sun.sunrise - startMin;
  if (startMin >= sun.sunset) return (sun.sunrise + 1440) - startMin;
  return 0;
};

globalThis.tdEstimateWeight = function tdEstimateWeight(state) {
  if (!state.activity) return 0;
  // Rough heuristic: activity base + days * per-day + crew multiplier.
  // Base weights align with the 4 canonical activities (Config.mjs).
  var base = { walk: 3.5, hike: 5, run: 2.5, cycle: 4 }[state.activity] || 5;
  var perDay = state.durationDays ? (state.durationDays * 0.8) : 0;
  var crewMult = state.crew === 'team' ? 1.6 : 1;
  return Math.round((base + perDay) * crewMult * 10) / 10;
};

globalThis.tdShowResetCancel = function tdShowResetCancel(btn) {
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
};

globalThis.tdClearResetConfirm = function tdClearResetConfirm(btn) {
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
};

globalThis.tdClearResetCancel = function tdClearResetCancel(btn) {
  if (!btn || !btn.parentNode) return;
  var existing = btn.parentNode.querySelector('[data-td-reset-cancel]');
  if (existing) existing.parentNode.removeChild(existing);
};

globalThis.handleResetClick = function handleResetClick(canvasEl, btn) {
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
};

globalThis.tdHydrateCustomPack = function tdHydrateCustomPack(canvasEl, state) {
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
};

globalThis.tdRestoreRadioGroup = function tdRestoreRadioGroup(canvasEl, selector, attr, value) {
  if (!value || !canvasEl) return;
  var opts = canvasEl.querySelectorAll(selector);
  if (!opts || !opts.length) return;
  for (var i = 0; i < opts.length; i++) {
    var opt = opts[i];
    if (!opt || !opt.getAttribute) continue;
    var v = opt.getAttribute(attr);
    opt.setAttribute('aria-checked', v === value ? 'true' : 'false');
  }
};
