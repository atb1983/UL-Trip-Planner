/* activity.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
import { isVeryHighEffort, sunriseBufferMinutes, effortGrade } from '/js/services/EffortGrade.mjs';

/**
 * The activity group's ROVING TAB STOP: `activeEl` is the one option Tab
 * lands on, every other option is programmatically focusable only (-1).
 *
 * A radiogroup is ONE tab stop (APG) whose arrows move between the options.
 * Before this, all five options were separate stops, so crossing "pick an
 * activity" cost five Tab presses and a screen reader walked five unrelated
 * buttons instead of one choice. Set at runtime (what.mjs wiring + the sync
 * below), never baked into the template, so it cannot go stale against the
 * state it reflects.
 */
globalThis.tdSetActivityTabStop = function tdSetActivityTabStop(canvasEl, activeEl) {
  if (!canvasEl || typeof canvasEl.querySelectorAll !== 'function') return;
  var opts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  for (var i = 0; i < opts.length; i++) {
    var opt = opts[i];
    if (!opt || typeof opt.setAttribute !== 'function') continue;
    opt.setAttribute('tabindex', opt === activeEl ? '0' : '-1');
  }
};

/**
 * Reflect an activity in the What-section radio group
 * (#td-activity-grid .td-activity-opt). The single implementation for every
 * PROGRAMMATIC activity write (route apply, AI preset, custom-activity
 * delete) — a stale aria-checked is invisible to screen readers while the
 * trip itself has already moved on.
 *
 * It carries the group's roving tab stop too (tdSetActivityTabStop): the
 * CHECKED radio is the stop. With nothing checked — a fresh plan — the first
 * option keeps it, so the group stays reachable while the trip has no
 * activity yet.
 */
globalThis.tdSyncActivityGrid = function tdSyncActivityGrid(canvasEl, activity) {
  if (!canvasEl || typeof canvasEl.querySelectorAll !== 'function') return;
  var opts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');
  var checkedEl = null;
  for (var i = 0; i < opts.length; i++) {
    var opt = opts[i];
    if (!opt || typeof opt.getAttribute !== 'function') continue;
    var isChecked = opt.getAttribute('data-activity') === activity;
    opt.setAttribute('aria-checked', String(isChecked));
    if (isChecked && !checkedEl) checkedEl = opt;
  }
  tdSetActivityTabStop(canvasEl, checkedEl || opts[0]);
};

globalThis.tdActivityStorageLabel = function tdActivityStorageLabel(activityId) {
  switch (activityId) {
    case 'walk': return 'Walk';
    case 'hike': return 'Hike';
    case 'run': return 'Run';
    case 'cycle': return 'Cycle';
    default: return null;
  }
};

globalThis.tdHasCustomActivity = function tdHasCustomActivity() {
  var custom = tdLoadCustomActivity();
  return !!(custom && (custom.name || '').trim());
};

globalThis.tdActivityAvailable = function tdActivityAvailable(activityId) {
  // Activities are a CORE feature, not a gated plugin (the Activities
  // Customisation extension was retired): the only thing that can remove an
  // activity is the user switching that activity off in Preferences. The
  // custom chip follows the ONE owner of the saved definition — a saved custom
  // activity is a choice the user can take, regardless of any stale flag.
  if (activityId === 'custom') return tdHasCustomActivity();
  var label = tdActivityStorageLabel(activityId);
  if (!label) return true;
  var ls = (typeof window !== 'undefined' && window.localStorage) ? window.localStorage : null;
  try {
    return !ls || ls.getItem('activity_' + label) !== 'false';
  } catch (_) { return true; }
};

// The activity a fallback lands on: the first the user can actually take.
// Every built-in is available unless the user switched it off, so this walks
// the product order; 'custom' is the last resort and only while it is defined.
globalThis.tdFirstAvailableActivity = function tdFirstAvailableActivity() {
  var defaults = ['walk', 'hike', 'cycle', 'run'];
  for (var i = 0; i < defaults.length; i++) {
    if (tdActivityAvailable(defaults[i])) return defaults[i];
  }
  if (tdActivityAvailable('custom')) return 'custom';
  return 'walk';
};

// Activity-selection memory (user request 2026-11: "persist the previously
// selected activity"). It mirrors the crew memory beside it: the choice is a
// PREFERENCE, not trip state — a restored draft always carries its own answer
// and wins, and Reset clears the key because Reset is the user asking for a
// blank plan. Only the grid's own option ids can come back out of storage, so
// a renamed or hand-edited value cannot select a tile that is not there.
var TD_ACTIVITY_PERSIST_KEY = 'td_designer_activity_selection';
var TD_ACTIVITY_PERSIST_IDS = ['walk', 'hike', 'cycle', 'run', 'custom'];

globalThis.tdPersistActivitySelection = function tdPersistActivitySelection(activity, intensity) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    var id = String(activity || '').trim();
    if (!id) {
      window.localStorage.removeItem(TD_ACTIVITY_PERSIST_KEY);
      return;
    }
    window.localStorage.setItem(TD_ACTIVITY_PERSIST_KEY, JSON.stringify({
      activity: id,
      intensity: String(intensity || '').trim()
    }));
  } catch (_) { /* storage unavailable — the memory is best-effort */ }
};

globalThis.tdReadPersistedActivitySelection = function tdReadPersistedActivitySelection() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    var raw = window.localStorage.getItem(TD_ACTIVITY_PERSIST_KEY);
    if (!raw) return null;
    var doc = JSON.parse(raw);
    var id = (doc && typeof doc.activity === 'string') ? doc.activity.trim() : '';
    if (TD_ACTIVITY_PERSIST_IDS.indexOf(id) === -1) return null;
    var intensity = (doc && typeof doc.intensity === 'string')
      ? doc.intensity.trim().slice(0, 20) : '';
    return { activity: id, intensity: intensity };
  } catch (_) { return null; }
};

globalThis.tdClearPersistedActivitySelection = function tdClearPersistedActivitySelection() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(TD_ACTIVITY_PERSIST_KEY);
    }
  } catch (_) {}
};

/**
 * Fill a plan that has NO activity with the one chosen last session. The
 * draft's own value always wins (`state.activity` non-empty → no-op), and an
 * activity the user has switched off in Preferences is not offered back.
 * Returns whether the state was adopted.
 */
globalThis.tdAdoptPersistedActivity = function tdAdoptPersistedActivity(canvasEl) {
  var saved = tdReadPersistedActivitySelection();
  if (!saved) return false;
  var state = tdGetState();
  if (!state || state.activity) return false;
  if (!tdActivityAvailable(saved.activity)) return false;
  state.activity = saved.activity;
  state.intensity = saved.activity === 'custom'
    ? (state.customIntensity || saved.intensity || 'mod')
    : tdIntensityFor(saved.activity);
  if (typeof tdSyncActivityGrid === 'function') tdSyncActivityGrid(canvasEl, saved.activity);
  if (typeof tdRefreshCompletion === 'function') tdRefreshCompletion(canvasEl, state);
  return true;
};

globalThis.tdClearSuggestedSelection = function tdClearSuggestedSelection(canvasEl) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector('#td-suggested-presets');
  if (!host) return;
  var kids = (host.children && host.children.length) ? host.children : (host._children || []);
  for (var i = 0; i < kids.length; i++) {
    if (kids[i] && typeof kids[i].setAttribute === 'function' && kids[i].classList) {
      tdSetActive(kids[i], false);
    }
  }
};

globalThis.tdActivityChipLabel = function tdActivityChipLabel(activity) {
  if (!activity) return 'Trip';
  return activity.charAt(0).toUpperCase() + activity.slice(1);
};

// The LOCALIZED activity word for chip copy and preset popovers. The stored
// activity is data ('walk'), so the label is a translation, not the data's
// own casing — `tdActivityChipLabel` capitalises the raw value and stays the
// fallback for an activity the dictionary does not know.
globalThis.tdActivityLabelI18n = function tdActivityLabelI18n(activity) {
  var raw = tdActivityChipLabel(activity);
  if (!activity) return raw;
  if (activity === 'custom') return tdResolveBadgeText('designer.what.activity.custom', raw);
  return tdResolveBadgeText('designer.what.activity.' + String(activity).toLowerCase(), raw);
};

globalThis.tdFormatSuggestedDuration = function tdFormatSuggestedDuration(durationDays) {
  var d = (typeof durationDays === 'number') ? durationDays : Number(durationDays);
  if (isFinite(d) && d > 0 && d < 1) {
    return (typeof tdResolveBadgeText === 'function')
      ? tdResolveBadgeText('designer.when.quickDurationShort', '2-3h')
      : '2-3h';
  }
  if (isFinite(d) && d > 0) return d + 'd';
  return '';
};

// `roundTrip` is optional: a suggestion whose shape was decided by a measured
// place appends the designer's own shape marker (↺ returns to start / → one
// way, the same pair the Where peek uses) so the chip states whether the way
// back is included in that distance. Callers with no shape (a bare archetype)
// get exactly the caption they had before.
globalThis.tdSuggestedChipDesc = function tdSuggestedChipDesc(activity, durationDays, distance, roundTrip) {
  var dur = (typeof tdFormatSuggestedDuration === 'function')
    ? tdFormatSuggestedDuration(durationDays)
    : (durationDays + 'd');
  var shape = (typeof roundTrip === 'boolean') ? (roundTrip ? ' ↺' : ' →') : '';
  // The caption states a reading, so it states it once: a measured leg
  // (3.404870598488586) is written 3.4, never at full float precision.
  var kmText = (typeof tdFormatDistanceKm === 'function')
    ? tdFormatDistanceKm(distance)
    : String(distance);
  return tdActivityLabelI18n(activity) + ' · ' + dur + ' · ' + kmText + 'km' + shape;
};

globalThis.tdReadFavouriteSuggestionNames = function tdReadFavouriteSuggestionNames() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    var raw = window.localStorage.getItem('td_favourite_places');
    if (!raw) return [];
    var arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (p) { return p && p.name; }).map(function (p) { return p.name; });
  } catch (_) { return []; }
};

// The canonical document lives in js/custom-activity.mjs, which also owns the
// one-way migration off the legacy flat pair. Reading it here directly is what made
// the designer the one surface that saw a different answer from the two panels
// (D20): it consulted the JSON and never the flat keys, while they consulted the
// flat keys and never the JSON.
globalThis.tdLoadCustomActivity = function tdLoadCustomActivity() {
  if (typeof window !== 'undefined' && window.CustomActivity
      && typeof window.CustomActivity.read === 'function') {
    return window.CustomActivity.read();
  }
  if (typeof window === 'undefined' || !window.localStorage) return null;
  // No owner loaded (a bridge-less context). Report nothing rather than guessing:
  // this function's callers write the value back, so a guess becomes a new store.
  return null;
};

// ONE writer, shared with both config panels. The designer's copy of the store
// is gone: it is the third writer D20 counted, and the only one that had no
// counterpart to disagree with — which is why the drift was invisible here.
globalThis.tdSaveCustomActivity = function tdSaveCustomActivity(name, intensity) {
  if (typeof window !== 'undefined' && window.CustomActivity
      && typeof window.CustomActivity.save === 'function') {
    window.CustomActivity.save(name, intensity);
  }
};

globalThis.tdRenderCustomActivityOpt = function tdRenderCustomActivityOpt(canvasEl) {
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
  // The pencil is the EDIT door, and it only exists once there is something to
  // edit: without a definition the tile itself opens the drawer (there is
  // nothing to select yet), so a visible pencil would be a second way into the
  // same empty form. `data-custom-defined` also hides the tile's own ✏️ (CSS),
  // so the slot never shows two pencils.
  if (opt) opt.setAttribute('data-custom-defined', name ? 'true' : 'false');
  var editBtn = canvasEl.querySelector('#td-custom-activity-edit');
  if (editBtn) {
    if (name) editBtn.removeAttribute('hidden');
    else editBtn.setAttribute('hidden', '');
  }
};

globalThis.tdApplyCustomActivity = function tdApplyCustomActivity(canvasEl, name, intensity) {
  var customNameVal = name || tdResolveBadgeText('designer.what.customActivity', 'Custom activity');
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
};

// Delete the persisted custom-activity definition (the Custom Activity Pack
// panel's 🗑️ action): clears BOTH the canonical JSON key and the legacy
// flat keys (older builds + the inspector panel write those), resets the
// trip state, and falls back to a real activity so a trip never dangles on
// activity='custom' with no definition.
globalThis.tdDeleteCustomActivity = function tdDeleteCustomActivity(canvasEl) {
  // Through the ONE writer, so the legacy flat pair goes with the document. This
  // block was a FOURTH place the two key families were listed side by side, and it
  // is the reason the legacy keys survived the migration at all.
  tdSaveCustomActivity(null);
  // tdFirstAvailableActivity already excludes 'custom' once the definition
  // is gone, so the trip lands on a real profile (walk/hike/run/cycle).
  var fallback = (typeof tdFirstAvailableActivity === 'function')
    ? tdFirstAvailableActivity() : 'walk';
  // `intensity` is the written-through MIRROR of the grade, and deleting the
  // definition changes the grade (the fallback activity has its own) — so it is
  // rewritten here. Leaving it behind is how a deleted custom 'high' activity
  // kept watering a walk as high-output and kept the hero badge on High while
  // the Conditions card graded the same trip Low (audit 2026-09-20).
  if (typeof tdStateStore !== 'undefined' && tdStateStore.batch) {
    tdStateStore.batch({
      activity: fallback,
      customActivityName: '',
      customIntensity: '',
      intensity: effortGrade({ activity: fallback })
    });
  } else {
    var state = tdGetState();
    state.activity = fallback;
    state.customActivityName = '';
    state.customIntensity = '';
    state.intensity = effortGrade({ activity: fallback });
  }
  tdRenderCustomActivityOpt(canvasEl);
  if (typeof tdHydrateCustomPack === 'function') {
    try { tdHydrateCustomPack(canvasEl, tdGetState()); } catch (_) { /* best-effort */ }
  }
  // Reflect the fallback selection in the activity radio group.
  tdSyncActivityGrid(canvasEl, fallback);
  if (typeof globalShowToast === 'function') {
    try {
      globalShowToast(tdResolveBadgeText('designer.what.customDeleted', '🗑️ Custom activity deleted'), 'success');
    } catch (_) { /* best-effort */ }
  }
};

globalThis.tdRefreshRecommendedChipLabels = function tdRefreshRecommendedChipLabels(canvasEl) {
  if (!canvasEl || typeof canvasEl.querySelector !== 'function') return;
  var recStart = canvasEl.querySelector('.td-when-chip[data-start-segment="recommended"]');
  var recDur = canvasEl.querySelector('.td-when-chip[data-duration-days="recommended"]');
  if (!recStart && !recDur) return;
  var state = tdGetState();
  var startBase = tdResolveBadgeText('designer.when.rec.start', 'Recommended start:');
  var durBase = tdResolveBadgeText('designer.when.rec.duration', 'Recommended return:');
  if (recStart) {
    var iso = tdRecommendedStartInfo(state).iso;
    if (iso) recStart.textContent = startBase + ' ' + tdFormatDateSmart(iso);
  }
  if (recDur) {
    var info = tdRecommendedDurationInfo(state);
    if (info && info.label) recDur.textContent = durBase + ' ' + info.label;
  }
};

globalThis.tdRecommendedStartInfo = function tdRecommendedStartInfo(state) {
  var now = new Date();
  var base = (state && state.startDate) ? new Date(state.startDate) : now;
  if (isNaN(base.getTime())) base = now;
  var temp = null;
  if (typeof window !== 'undefined' && window.__tdLastWeatherData &&
      typeof window.__tdLastWeatherData.temp === 'number') {
    temp = window.__tdLastWeatherData.temp;
  }
  var hot = (temp !== null && temp >= 28);
  // Activity-aware start: high-effort trips (cycle, or a custom activity graded high); very-high-effort trips (run, or a custom activity graded veryHigh) start at first light via the promoted top tier.
  // the user graded High) start AT sunrise (buffer 0) — the effort generates
  // body heat, so the safest window begins at first light to beat the midday
  // heat; walk/hike get the full daylight buffer (60min, 15min when hot) so
  // they never start in the dark. The grade and the buffer are BOTH the shared
  // rule (js/services/EffortGrade.mjs) — TripTimeAdvisor states the same
  // sentence for the same trip and used to carry its own copy of both.
  var activity = (state && state.activity) || '';
  // The FIRST-LIGHT tier is EffortGrade's top one (`veryHigh`, i.e. a run);
  // `high` is the middle tier (cycle) and keeps a daylight buffer. Asking
  // `isHighEffort` here labelled a run's sunrise start "Safest departure" — the
  // buffer was 0 while the sentence for it was never chosen.
  var firstLight = isVeryHighEffort(state);
  var buffer = sunriseBufferMinutes(state, { hot: hot }); // minutes after sunrise

  var sun = tdComputeSunTimes(base);
  var dayStart = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  var sunrise = new Date(dayStart.getTime() + sun.sunrise * 60000);
  var sunset = new Date(dayStart.getTime() + sun.sunset * 60000);

  var recMs = sunrise.getTime() + buffer * 60000;
  var reasonKey = firstLight ? 'designer.when.rec.startEffort' : 'designer.when.rec.startDefault';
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

  // The SAME rule TripTimeAdvisor.recommendedDepart states (user report
  // 2026-11-20): the dawn window while it is still ahead, otherwise the trip's
  // own planned start. This used to clamp to `now + 5 min`, so the pill said
  // 15:06 while the forecast timeline said 15:10 four minutes later — a floor
  // on the clock cannot be a recommendation two surfaces agree on.
  if (recMs < now.getTime()) {
    if (now.getTime() < sunset.getTime() - 30 * 60000) {
      // Sunrise already passed but there's daylight left — depart ASAP, and
      // "ASAP" is stated as the plan's own start, not a moving minute.
      recMs = Math.max(base.getTime(), recMs);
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
  } else if (firstLight && temp !== null && temp >= 5 && temp <= 12) {
    reasonKey = 'designer.when.rec.primeRunning';
    reasonVars = {
      time: tdClock(sun.sunrise + buffer),
      sunrise: tdClock(sun.sunrise),
      buffer: String(buffer),
      temp: (typeof tdFormatTemp === 'function') ? tdFormatTemp(temp) : (String(Math.round(temp)) + '°C'),
      activity: activityLabel
    };
  }

  return {
    iso: tdFormatDateToISO(new Date(recMs)),
    reason: tdI18nFmt(reasonKey, 'Safest departure', reasonVars)
  };
};

globalThis.tdShowRecommendedTip = function tdShowRecommendedTip(canvasEl, kind, anchorEl) {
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
};

globalThis.tdHideRecommendedTip = function tdHideRecommendedTip(canvasEl) {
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
};
