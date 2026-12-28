/* when.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdWhenStartIsPast = function tdWhenStartIsPast(state) {
  if (!state || !state.startDate) return false;
  var ms = Date.parse(state.startDate);
  return !isNaN(ms) && ms < Date.now();
};

globalThis.tdTuneSuggestionDuration = function tdTuneSuggestionDuration(baseDuration, avgDuration) {
  if (typeof avgDuration !== 'number' || !isFinite(avgDuration) || avgDuration <= 0) return baseDuration;
  var tuned = Math.round(baseDuration + (avgDuration - 2) * 0.5);
  return Math.min(7, Math.max(1, tuned));
};

globalThis.tdRefreshWhenSummary = function tdRefreshWhenSummary(canvasEl) {
  tdRefreshRangePillLabel(canvasEl);
  tdRefreshDetailPillLabels(canvasEl);
  if (!canvasEl) return;
  // The pace note describes the SAME window this pass just repainted, so it is
  // refreshed with it — a note left over from the previous departure would be
  // the contradiction it exists to prevent (user request 2026-11-18).
  try { tdRefreshWhenPaceNote(canvasEl); } catch (_) { /* best-effort */ }
  var state = tdGetState();
  var heroStart = canvasEl.querySelector('#td-hero-start');
  var heroLabel = canvasEl.querySelector('#td-hero-start-label') || canvasEl.querySelector('#td-hero-start-day');
  var heroFix = canvasEl.querySelector('#td-hero-fix-past');
  var inspStart = canvasEl.querySelector('[data-bind="insp-sum-start"]');

  var isPast = tdWhenStartIsPast(state);

  if (state && state.startDate) {
    var dt = new Date(state.startDate);
    if (!isNaN(dt.getTime())) {
      var parts = (typeof tdHeroStartParts === 'function') ? tdHeroStartParts(state.startDate) : null;
      var hh = String(dt.getHours()).padStart(2, '0');
      var mm = String(dt.getMinutes()).padStart(2, '0');
      var timeStr = hh + ':' + mm;
      var dayStr = parts && parts.day ? parts.day : (function () {
        var days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        try {
          var raw = (typeof tdI18nText === 'function') ? tdI18nText('designer.when.weekdaysShort', '') : '';
          if (raw && raw !== 'designer.when.weekdaysShort') days = String(raw).split(',');
        } catch (_) {}
        return days[dt.getDay()] + ' ' + (dt.getMonth() + 1) + '/' + dt.getDate();
      })();

      if (heroStart) heroStart.removeAttribute('hidden');
      if (heroLabel) {
        var _heroTimeStr = (parts && parts.time) ? parts.time : timeStr;
        if (isPast) {
          _heroTimeStr = ((typeof tdResolveBadgeText === 'function')
            ? tdResolveBadgeText('designer.badge.pastTime', '\u23F0 Past \u2022 ')
            : '⏰ Past \u2022 ') + _heroTimeStr;
        }
        heroLabel.textContent = [dayStr, _heroTimeStr].filter(Boolean).join(' · ');
      }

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
          var pastTxt = (typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText('designer.badge.pastStart', '⏰ In the past') : '⏰ In the past';
          var fixTxt = (typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText('designer.insp.pastFixBtn', 'Fix') : 'Fix';
          var fixTitle = (typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText('designer.insp.pastFixTitle', 'Set start to now') : 'Set start to now';
          inspStart.innerHTML = tdEscapeHtml ? tdEscapeHtml(pastTxt) : pastTxt;
          inspStart.innerHTML += ' <button type="button" class="td-when-fix-btn" id="td-when-fix-past" title="' + (tdEscapeHtml ? tdEscapeHtml(fixTitle) : fixTitle) + '">' + (tdEscapeHtml ? tdEscapeHtml(fixTxt) : fixTxt) + '</button>';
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
      inspStart.textContent = tdResolveBadgeText('designer.insp.summary.pending', 'Pending');
    }
  }
};

// "13 h 20 m" — a duration label for the pace note. Formatting only: the pace
// MODEL lives in one place (ActiveTripView's atRouteFeasibility), and this must
// never grow a second opinion about what fits.
function tdPaceDurLabel(min) {
  var m = Math.max(0, Math.round(Number(min) || 0));
  var h = Math.floor(m / 60);
  var r = m % 60;
  return h + ' h ' + (r < 10 ? '0' : '') + r + ' m';
}

/**
 * The WHEN section's pace sanity note (user request 2026-11-18: "in the WHEN
 * section we do have the BEST departure and the BEST return … show a little
 * note if the user has already selected something and mention that perhaps it
 * is too unrealistic").
 *
 * It is a READER, not a second owner: the verdict comes from
 * `window.atRouteFeasibility` — the one derivation whose number the Trip Score's
 * Route row charges — so the note and the score can never disagree. Nothing
 * selected, nothing to grade, or no feasibility seam loaded ⇒ hidden. Amber
 * (`med`) when the window is tight, severe when the walking does not fit, and a
 * muted line when it DOES fit — a check the user can only see when it fails is
 * indistinguishable from one that never ran (user report: "I don't see it").
 */
// The note states a fact about the WHOLE trip, so it re-reads on EVERY state
// change — distance, activity, ascent, round trip, duration, start (user report
// 2026-11-18: the line kept the old numbers after the trip changed). Every
// writer of those values goes through tdStateStore, so one subscription here
// covers them all; asking each writer to remember this module is how it went
// stale in the first place. Debounced, because one chip click writes several
// keys and one repaint is enough.
var _tdPaceNoteStoreBound = false;
function _tdBindPaceNoteStore() {
  if (_tdPaceNoteStoreBound) return;
  var store = null;
  try { store = (typeof tdStateStore !== 'undefined' && tdStateStore) ? tdStateStore : null; } catch (_) { store = null; }
  if (!store && typeof globalThis !== 'undefined') store = globalThis.tdStateStore || null;
  if (!store || typeof store.onChange !== 'function') return;
  _tdPaceNoteStoreBound = true;
  var timer = null;
  store.onChange(function () {
    if (timer !== null || typeof setTimeout !== 'function') return;
    timer = setTimeout(function () {
      timer = null;
      var root = null;
      try {
        root = (typeof document !== 'undefined') ? (document.getElementById('shell-canvas')
          || document.getElementById('td-canvas') || document) : null;
      } catch (_) { root = null; }
      if (!root) return;
      try { tdRefreshWhenPaceNote(root); } catch (_) { /* best-effort */ }
    }, 60);
  });
}

// The verdict's pace is the ACTIVITY's own band (atRouteFeasibility reads
// draft.activity), so the sentence must name the same mode. Reporting a run
// paced at ~10 km/h as "1 h 26 m of walking" made the activity look ignored
// (user report: "take into account activity. i.e. running, walking, cycling,
// hiking. that affects the estimated time").
function _tdPaceModeLabel(activity) {
  var act = String(activity || 'hike').toLowerCase();
  var alias = { hiking: 'hike', walking: 'walk', running: 'run', cycling: 'cycle' };
  var known = { walk: 1, hike: 1, run: 1, cycle: 1 };
  var key = known[act] ? act : alias[act];
  if (!key) key = 'walk';
  var fallback = { walk: 'walking', hike: 'hiking', run: 'running', cycle: 'cycling' }[key];
  if (typeof tdI18nText === 'function') return tdI18nText('designer.when.paceMode.' + key, fallback);
  if (typeof tdResolveBadgeText === 'function') return tdResolveBadgeText('designer.when.paceMode.' + key, fallback);
  return fallback;
}

globalThis.tdRefreshWhenPaceNote = function tdRefreshWhenPaceNote(canvasEl) {
  _tdBindPaceNoteStore();
  // The pass can arrive with the canvas, with the inspector root, with the
  // document, or with nothing at all (a store-driven repaint) — resolve the
  // element by id, so a root that cannot query is not a reason to skip the
  // repaint and leave the old numbers on screen.
  var host = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-when-pace-note') : null;
  var applyBtn = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-when-pace-apply') : null;
  // Same resolution as the note: the pass arrives with the canvas, the
  // inspector root or the document, and the action must be reachable from all
  // three (otherwise the offer appears with no button beside it).
  if (!applyBtn && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    applyBtn = document.getElementById('td-when-pace-apply');
  }
  if (applyBtn && typeof applyBtn.hidden !== 'boolean') applyBtn.hidden = true;
  // The STICKY BAR mirrors the verdict beside the CTA (user request 2026-11-19:
  // "the CREATE TRIP could become amber and show the simpler version of the
  // pace note ... and a little cta to just fix it"). Same resolution rules as
  // the note: the pass arrives with the canvas, the inspector root or the
  // document, and the bar must be reachable from all three.
  var warnHost = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-deploy-warn') : null;
  var warnText = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-deploy-warn-text') : null;
  var warnFix = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-deploy-warn-fix') : null;
  var deployBtn = (canvasEl && typeof canvasEl.querySelector === 'function')
    ? canvasEl.querySelector('#td-btn-deploy-sticky') : null;
  if (typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    if (!warnHost) warnHost = document.getElementById('td-deploy-warn');
    if (!warnText) warnText = document.getElementById('td-deploy-warn-text');
    if (!warnFix) warnFix = document.getElementById('td-deploy-warn-fix');
    if (!deployBtn) deployBtn = document.getElementById('td-btn-deploy-sticky');
  }
  var clearStickyWarn = function () {
    if (warnHost) warnHost.hidden = true;
    if (warnText) warnText.textContent = '';
    if (warnFix) warnFix.hidden = true;
    if (deployBtn && typeof deployBtn.removeAttribute === 'function') {
      deployBtn.removeAttribute('data-pace-warn');
      // The description was only there for this warning; a stale one would make
      // a screen reader read a shortfall the window no longer has.
      deployBtn.removeAttribute('aria-describedby');
    }
  };
  // One FIX, two buttons: the WHEN note's action and the sticky bar's press the
  // same recommended-duration chip, so the two offers cannot drift apart. The
  // days the probe approved live here, because the fix must apply exactly the
  // window the verdict just called feasible.
  var recDays = 0;
  var _tdApplyPaceFix = function () {
    // The chip is the owner of "choose Best return" (it stores the duration AND
    // the intent flag), so the action presses it rather than repeating it.
    var chip = null;
    try {
      chip = (typeof document !== 'undefined' && document.querySelector)
        ? document.querySelector('.td-when-chip[data-duration-days="recommended"]') : null;
    } catch (_) { chip = null; }
    if (chip && typeof chip.click === 'function') { chip.click(); return; }
    try {
      var st = (typeof tdGetState === 'function') ? tdGetState() : null;
      if (st && typeof tdSetDuration === 'function') tdSetDuration(canvasEl, recDays, 'recommended');
    } catch (_) { /* best-effort */ }
  };
  // The detail-label pass is ALSO called with the inspector root, which hosts
  // no note — resolve the element by id the way the distance pill does, or a
  // distance edit would never refresh what is on the canvas.
  if (!host && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
    host = document.getElementById('td-when-pace-note');
  }
  if (!host) return;
  var hide = function () {
    host.hidden = true;
    host.textContent = '';
    if (host.classList) {
      host.classList.remove('is-tight');
      host.classList.remove('is-severe');
      host.classList.remove('is-ok');
    }
    if (typeof host.removeAttribute === 'function') host.removeAttribute('data-tier');
    if (applyBtn) applyBtn.hidden = true;
    clearStickyWarn();
  };
  var state = (typeof tdGetState === 'function') ? tdGetState() : null;
  // Only a CHOSEN window can be unrealistic; an empty WHEN has nothing to say.
  if (!state || !state.startDate) return hide();
  // Grade the SAME draft the Trip Score grades, not the raw state fields: the
  // score's draft resolves the trip's distance through the one resolver
  // (tdTripDistanceLabel.km — own distance first, then the located points), so
  // building a private `{distance: state.distance}` here graded 0 km on the
  // routed Ciudad Real → Madrid trip while the Plan Review row said 160 km
  // (user report 2026-11-18). Falls back to the state fields only when the
  // score builder is not loaded.
  var draft = null;
  if (typeof tdEnvScoreDraft === 'function') {
    try { draft = tdEnvScoreDraft(state); } catch (_) { draft = null; }
  }
  if (!draft) {
    draft = {
      distance: state.distance,
      activity: state.activity,
      durationDays: state.durationDays,
      ascent: state.ascent,
      intensity: state.intensity
    };
  }
  var check = null;
  try {
    if (typeof window !== 'undefined' && typeof window.atRouteFeasibility === 'function') {
      // The note is about THIS departure and return (user request 2026-11-18:
      // "make the WHEN note itself departure-aware, so a late start is judged
      // against the light it has"). A 16:00 start is graded against the hour of
      // daylight day one still has, not against a full day it will never see.
      // The score's draft carries no departure, so scoring stays
      // departure-independent and the note is deliberately the stricter of the
      // two when the clock is late.
      var _dep = (typeof tdDepartureDayFields === 'function') ? tdDepartureDayFields(state) : null;
      check = window.atRouteFeasibility(_dep ? Object.assign({}, draft, _dep) : draft);
    }
  } catch (_) { check = null; }
  if (!check || !check.canScore) return hide();
  var tier = check.verdict === 'infeasible' ? 'severe'
    : (check.verdict === 'tight' ? 'tight' : 'ok');
  var n = Number(check.kmPerDay).toFixed(1);
  var h = tdPaceDurLabel(check.neededMin);
  var paceMode = _tdPaceModeLabel(draft.activity);
  var txt = tier === 'severe'
    ? tdI18nFmt('designer.when.paceSevere',
      'This departure and return look unrealistic — {n} km/day needs {h} of {mode}; {o} more than the window leaves.',
      { n: n, h: h, o: tdPaceDurLabel(check.overrunMin), mode: paceMode })
    : tier === 'tight'
      ? tdI18nFmt('designer.when.paceTight',
        'This departure and return are tight — {n} km/day needs {h} of {mode}; the window leaves {a}.',
        { n: n, h: h, a: tdPaceDurLabel(check.availableMin), mode: paceMode })
      : tdI18nFmt('designer.when.paceOk',
        'This window fits — {n} km/day needs {h} of {mode}; the window leaves {a}.',
        { n: n, h: h, a: tdPaceDurLabel(check.availableMin), mode: paceMode });
  // WHAT the verdict counted, in the same sentence the reader is looking at
  // (user request 2026-11-18: "shall we mention that we are taking into account
  // breaks and in this case that you will be resting or not walking during
  // night hours?"). Breaks belong to a day plan and are deliberately NOT in a
  // sub-day budget, so the copy has to say which of the two applies — the same
  // arithmetic the verdict just used.
  var breaksCounted = Number(check.breakMin) > 0
    && Number(check.neededMin) > Number(check.movingMin);
  txt += ' ' + (breaksCounted
    ? tdI18nFmt('designer.when.paceBreaks', 'Breaks are already included in that time.', {})
    : tdI18nFmt('designer.when.paceWalkOnly', 'That is {mode} time \u2014 breaks are not counted.', { mode: paceMode }));
  var nights = Number(check.nights) || 0;
  if (nights > 0) {
    txt += ' ' + (nights === 1
      ? tdI18nFmt('designer.when.paceNightOne',
        'Night hours are for sleeping, not walking \u2014 one night\u2019s sleep and pitch are already taken out.', {})
      : tdI18nFmt('designer.when.paceNightMany',
        'Night hours are for sleeping, not walking \u2014 {k} nights\u2019 sleep and pitch are already taken out.',
        { k: nights }));
  }
  // Offer the FIX when the route is impossible and the designer's own
  // recommendation lands a window that holds it — never a button that promises
  // something the derivation would still reject (user request 2026-11-18).
  if (applyBtn) {
    // Resolve the recommendation the same way as the verdict: through the
    // global seam, so a host that only publishes window.* is still offered it.
    var _recInfo = (typeof tdRecommendedDurationInfo === 'function')
      ? tdRecommendedDurationInfo
      : ((typeof window !== 'undefined' && typeof window.tdRecommendedDurationInfo === 'function')
        ? window.tdRecommendedDurationInfo : null);
    if (tier === 'severe' && _recInfo
        && typeof window !== 'undefined' && typeof window.atRouteFeasibility === 'function') {
      try {
        var rec = _recInfo(state);
        var rd = rec && Number(rec.days);
        if (rd > 0) {
          // Same departure-day input as the recommendation itself: the offer is
          // only honest about the chosen start if the probe sees it too.
          var _depFields = tdDepartureDayFields(state);
          var probe = window.atRouteFeasibility(Object.assign({}, draft,
            { durationDays: rd }, _depFields || {}));
          if (probe && probe.canScore && probe.verdict === 'ok') recDays = rd;
        }
      } catch (_) { recDays = 0; }
    }
    applyBtn.hidden = !(recDays > 0);
    if (recDays > 0) {
      txt += ' ' + (recDays === 1
        ? tdI18nFmt('designer.when.paceSuggestOne', 'Recommended return fits this route in one day.', {})
        : tdI18nFmt('designer.when.paceSuggestMany', 'Recommended return fits this route in {d} days.', { d: recDays }));
      if (!applyBtn.__tdPaceWired && typeof applyBtn.addEventListener === 'function') {
        applyBtn.__tdPaceWired = true;
        applyBtn.addEventListener('click', _tdApplyPaceFix);
      }
    }
  }
  // Severe verdicts reach the CREATE TRIP bar too: amber CTA, the shortfall in
  // one line under it, and the same fix. Deliberately NOT a block — the user
  // asked to keep creating possible, with the warning stated where the decision
  // is made ("so we allow the user to create the trip but there is that
  // warning"). aria-describedby carries the line to a focused button, since the
  // bar's text is otherwise only reachable by browsing.
  if (tier === 'severe') {
    if (deployBtn && typeof deployBtn.setAttribute === 'function') {
      deployBtn.setAttribute('data-pace-warn', 'high');
      if (warnText && warnText.id) deployBtn.setAttribute('aria-describedby', warnText.id);
    }
    if (warnText) {
      warnText.textContent = tdI18nFmt('designer.deploy.warnHigh',
        '{n} km/day needs {h} of {mode} \u2014 this window can\u2019t hold it.',
        { n: n, h: h, mode: paceMode });
    }
    if (warnHost) warnHost.hidden = false;
    if (warnFix) {
      // Only offer the fix the probe approved: a button that promises a window
      // the feasibility check would still reject is worse than no button.
      warnFix.hidden = !(recDays > 0);
      if (recDays > 0 && !warnFix.__tdPaceWired && typeof warnFix.addEventListener === 'function') {
        warnFix.__tdPaceWired = true;
        warnFix.addEventListener('click', _tdApplyPaceFix);
      }
    }
  } else {
    clearStickyWarn();
  }
  host.textContent = txt;
  host.hidden = false;
  if (host.classList) {
    host.classList.remove('is-tight');
    host.classList.remove('is-severe');
    host.classList.remove('is-ok');
    host.classList.add('is-' + tier);
  }
  if (typeof host.setAttribute === 'function') {
    host.setAttribute('data-tier', tier === 'severe' ? 'high' : (tier === 'tight' ? 'med' : 'ok'));
  }
};

globalThis.tdRefreshRangePillLabel = function tdRefreshRangePillLabel(canvasEl) {
  if (!canvasEl) return;
  var pill = canvasEl.querySelector('#td-range-pill');
  var pillVal = canvasEl.querySelector('#td-range-val');
  if (!pillVal) return;
  var state = tdGetState();
  var start = state.startDate;
  var days = state.durationDays;
  var planPending = function () {
    pillVal.textContent = tdResolveBadgeText('designer.when.startEnd', 'Start & End');
    if (pill && pill.classList && typeof pill.classList.remove === 'function') {
      pill.classList.remove('td-rng-past');
    }
    if (pill && typeof pill.removeAttribute === 'function') {
      pill.removeAttribute('aria-invalid');
    }
  };
  if (!start || typeof days !== 'number' || days < DURATION_MIN) {
    planPending();
    return;
  }
  // ONE owner for "when does this trip end" (see tdTripEndDate): the pill and
  // the Conditions card's trip range both read it, so the two surfaces that
  // state the same window cannot drift apart — they carried private copies of
  // this maths, and an overnight plan read a different end time on each.
  var endISO = tdTripEndDate(state);
  if (!endISO) {
    planPending();
    return;
  }
  var startMs = Date.parse(start);
  var endStr = tdFormatDate(endISO); // 'Sep 20, 08:13' — same format as start
  var durStr = tdFormatDuration(days);
  var isOvernight = state.durationSource === 'overnight';
  // ONE trip-type vocabulary (tdDurationTypeInfo): the label, its icon and
  // whether the label already COUNTS the length. Overnight is a SHAPE, not a
  // length: the stored fraction (e.g. 0.6d) would otherwise read as "Quick
  // Trip", and its label already carries the 🌙 inside the dictionary value
  // (the i18n walker rewrites the chip's text from it), so `icon` is empty for
  // it — prepending one put two moons on the pill.
  var typeInfo = tdDurationTypeInfo(days, state.durationSource);
  var typeLabel = typeInfo.label;
  var rel = tdRelativeStartCompact(start);
  // Structured label (user request): the pill reads as color-coded segments
  // — a 📅 start block (bright day + accent time), a 🏁 end block (same
  // split), then tinted ⏱ duration / type / ⏳ relative departure chips —
  // instead of one flat gray string, so the plan scans at a glance.
  var startStr = tdFormatDate(start); // 'Aug 14, 06:00'
  var startParts = startStr.split(', ');
  var startDay = startParts[0];
  var startTime = startParts.length > 1 ? startParts[1] : '';
  var endParts = endStr.split(', ');
  var endDay = endParts[0];
  var endTime = endParts.length > 1 ? endParts[1] : '';
  var typeIco = typeInfo.icon;
  var svgOpen = '<svg class="ul-ico-svg td-rng-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
  var arrowSvg = svgOpen + '<path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg>';
  function _rngTypeSvg() {
    if (state.durationSource === 'overnight') {
      return svgOpen + '<path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"></path></svg>';
    }
    if (days < 1) {
      return svgOpen + '<path d="M13 2 4 14h6l-1 8 9-12h-6z"></path></svg>';
    }
    if (days <= 1) {
      return svgOpen + '<path d="M3 20h18"></path><path d="M7 20v-8l5-4 5 4v8"></path><path d="M10 20v-4h4v4"></path></svg>';
    }
    if (days <= 2) {
      return svgOpen + '<path d="M3 20h18"></path><path d="M5 20l7-10 7 10"></path><path d="M8 20h8"></path></svg>';
    }
    if (days <= 4) {
      return svgOpen + '<path d="M2 19h20"></path><path d="M9.5 18.5 14 9l4.5 9.5"></path><path d="M4.5 18.5 8 12l1.6 2.7"></path></svg>';
    }
    return svgOpen + '<circle cx="12" cy="12" r="9"></circle><path d="m16 8-5 1-2 5 5-1 2-5Z"></path><circle cx="12" cy="12" r="1"></circle></svg>';
  }
  var durSvg = svgOpen + '<circle cx="12" cy="12" r="8.5"></circle><path d="M12 7.5V12l3 2"></path></svg>';
  var relSvg = svgOpen + '<path d="M5 22h14"></path><path d="M6 2h12v5a6 6 0 0 1-6 6 6 6 0 0 1-6-6V2Z"></path><path d="M6 7h12"></path></svg>';
  var pastSvg = svgOpen + '<circle cx="12" cy="13" r="7.5"></circle><path d="M12 10v3.5l2 1.5"></path><path d="M9 3h6"></path><path d="M12 3v2"></path></svg>';
  var customSvg = svgOpen + '<path d="M12 3v4"></path><path d="M12 17v4"></path><path d="M4.9 7.5 8.4 9.5"></path><path d="M15.6 14.5 19.1 16.5"></path><path d="M19.1 7.5 15.6 9.5"></path><path d="M8.4 14.5 4.9 16.5"></path><circle cx="12" cy="12" r="3"></circle></svg>';
  // The length tail is dropped when the type label ALREADY counts the trip
  // ('Day Trip' · 1 day, '2-Day Trip' · 2 days — the tail only repeated the
  // label). The labels that carry no length (Quick, Multi-Day, Extended, and
  // the 🌙 shape) keep it, because there it is the only number on the chip.
  var typeTail = (durStr && !typeInfo.statesLength) ? ' \u00B7 ' + tdEscapeHtml(durStr) : '';
  // User request: a start fine-tuned through the 📐 range picker is a
  // CUSTOM plan — prefix the structured value with an ✨ Custom chip so it
  // reads distinctly from the quick-start chips. This chip is now the ONLY
  // "custom" claim on the pill: the retired static CUSTOM label sat beside it
  // and said the same word twice (see the template note). Its text resolves
  // through the dictionary (it used to be a hardcoded English string next to
  // a translated sibling).
  var customPrefix = state.startSource === 'custom'
    ? '<span class="td-rng-chip td-rng-custom"><span class="td-rng-chip-ico" aria-hidden="true">' + customSvg + '</span> ' + tdEscapeHtml(tdI18nText('designer.when.custom', 'Custom')) + '</span>'
    : '';
  pillVal.innerHTML =
    customPrefix
    + '<span class="td-rng-start">'
      // Inline SVG, not the 📅 glyph: these marks sit in a 12px range pill, and
      // an emoji-only codepoint on a machine without an emoji font draws the
      // boxed hex code ("01F 4C5" — user report).
      + '<span class="td-rng-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgCalendar || '📅') + '</span>'
      + '<span class="td-rng-day">' + tdEscapeHtml(startDay) + '</span>'
      + (startTime ? '<span class="td-rng-time">' + tdEscapeHtml(startTime) + '</span>' : '')
    + '</span>'
    + '<span class="td-rng-arrow" aria-hidden="true">' + arrowSvg + '</span>'
    + '<span class="td-rng-end">'
      + '<span class="td-rng-ico" aria-hidden="true">' + ((window.UL_ICONS || {}).svgFlag || '🏁') + '</span>'
      + '<span class="td-rng-day">' + tdEscapeHtml(endDay) + '</span>'
      + (endTime ? '<span class="td-rng-time">' + tdEscapeHtml(endTime) + '</span>' : '')
    + '</span>'
    // Relative departure (⏳ soon / in 3h) sits BEFORE the duration/type chip
    // (user request), so the start context reads first and the trip shape
    // follows.
    + (rel ? '<span class="td-rng-chip td-rng-rel"><span class="td-rng-chip-ico" aria-hidden="true">' + relSvg + '</span> ' + tdEscapeHtml(rel) + '</span>' : '')
    // User request: the duration + trip-type chips are combined into ONE
    // green tinted chip — '⛺ Weekend Trip · 1.5d' — so the pill reads as a
    // single at-a-glance segment instead of two separate tinted pills.
    + (typeLabel ? '<span class="td-rng-chip td-rng-type"><span class="td-rng-chip-ico" aria-hidden="true">' + _rngTypeSvg() + '</span> ' + tdEscapeHtml(typeLabel)
        + typeTail + '</span>'
      : (durStr ? '<span class="td-rng-chip td-rng-dur"><span class="td-rng-chip-ico" aria-hidden="true">' + durSvg + '</span> ' + tdEscapeHtml(durStr) + '</span>' : ''))
    // User request: flag the pill while editing when the picked start has
    // already passed — instead of only discovering it at Create/Update time
    // (the ⏰ warning toast). The red chip + invalid pill styling surface
    // the problem on the When section itself so it can be fixed earlier.
    + (startMs < Date.now() ? '<span class="td-rng-chip td-rng-past"><span class="td-rng-chip-ico" aria-hidden="true">' + pastSvg + '</span> ' + tdEscapeHtml((typeof tdResolveBadgeText === 'function') ? tdResolveBadgeText('designer.when.pastChip', 'in the past') : 'in the past') + '</span>' : '');
  // Mirror the invalid state on the pill button itself (red ring + aria
  // so screen readers announce the invalid start too).
  if (pill && pill.classList && typeof pill.classList.toggle === 'function') {
    pill.classList.toggle('td-rng-past', startMs < Date.now());
  }
  if (pill && typeof pill.setAttribute === 'function') {
    if (startMs < Date.now()) {
      pill.setAttribute('aria-invalid', 'true');
      pill.setAttribute('title', tdResolveBadgeText('designer.insp.pastPill', 'Start date and time are in the past — pick a future start.'));
    } else {
      pill.removeAttribute('aria-invalid');
      if (pill.getAttribute && pill.getAttribute('title') === tdResolveBadgeText('designer.insp.pastPill', 'Start date and time are in the past — pick a future start.')) {
        pill.removeAttribute('title');
      }
    }
  }
};

globalThis.tdSyncWhenChips = function tdSyncWhenChips(canvasEl) {
  if (!canvasEl) return;
  var state = tdGetState();

  // Start group: a fresh plan (no startDate) highlights NOW; a chip the
  // user explicitly tapped stays pressed (☀️ TODAY records segment intent
  // — its value is now+90min and drifts every minute, so an ISO match
  // can't keep it pressed; 🛡️ Recommended keeps its own flag); a start
  // pinned "right about now" (within ±45 min — e.g. a draft that started
  // moments ago) keeps NOW highlighted. Any other concrete date/time —
  // e.g. from the Start/End range pill — leaves NO chip pressed (the
  // range pill + the When summary bar convey the precise value). The ⚙️
  // CUSTOM chip is gone; the range pill replaced it.
  var startSegment = '';
  if (!state.startDate) {
    startSegment = 'now';
  } else if (state.startSource === 'recommended') {
    // 🛡️ Recommended intent: the user tapped the Recommended chip, so it
    // stays pressed. We rely on the intent flag, NOT an ISO match — during
    // daylight the recommended departure lands minutes from the SOON value
    // (both sit on the "now" floor), so a value match alone cannot
    // distinguish intent.
    startSegment = 'recommended';
  } else if (state.startSource === 'today') {
    // ☀️ TODAY intent: the user explicitly tapped TODAY (start = now+90min
    // at tap time). The value only drifts DOWN as time passes, so a
    // plausibility window — [now-2h, now+3h] — keeps the chip pressed
    // through the trip while never mislabeling an unrelated start (e.g. a
    // restored draft whose date no longer resembles a TODAY pick).
    var todayMs = new Date(state.startDate).getTime();
    if (!isNaN(todayMs) && todayMs >= Date.now() - 2 * 60 * 60 * 1000
        && todayMs <= Date.now() + 3 * 60 * 60 * 1000) {
      startSegment = 'today';
    }
  }
  // Value-based derivation: runs whenever intent didn't decide (no intent
  // flag, or an implausible TODAY) so the group never drifts to zero
  // selection for fresh/NOW plans.
  if (!startSegment) {
    // 1) "Right about now" first: a fresh plan / SOON click stores the
    //    SOON offset (tdStartISOForSegment) — exact-matching a later preset
    //    first would mislabel a SOON start as a date-pinned one.
    var storedMs = new Date(state.startDate).getTime();
    if (!isNaN(storedMs) && Math.abs(Date.now() - storedMs) <= 45 * 60 * 1000) {
      startSegment = 'now';
    }
    // 2) Exact preset match for date-pinned starts (TOMORROW/+2 carry
    //    stable canonical times).
    if (!startSegment) {
      var segChips = ['tomorrow', '+2'];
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
    var seg = startButtons[b].getAttribute('data-start-segment');
    startButtons[b].setAttribute('aria-pressed', seg === startSegment ? 'true' : 'false');
    // The chip's DERIVED value, stated on its own tooltip (audit): SOON and
    // TODAY are three different offsets behind one vocabulary (now+10min,
    // now+90min, 08:00 for the day-pinned pair) and nothing on screen said so.
    // Read from tdStartISOForSegment — the SAME function the chip writes with
    // — so the tooltip cannot quote a value the chip would not store. Skipped
    // for 🛡️ Recommended: its tooltip is the richer why-tip it already owns
    // (aria-describedby → #td-when-rec-tip).
    if (seg && seg !== 'recommended' && typeof startButtons[b].setAttribute === 'function') {
      var segISO = tdStartISOForSegment(seg);
      startButtons[b].setAttribute('title', tdStartChipTitle(seg, segISO));
    }
  }

  // Duration group: exact preset match (0.1/1/2) highlights the chip;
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
  var fromOvernight = state.durationSource === 'overnight';
  for (var d = 0; d < durButtons.length; d++) {
    var cv = durButtons[d].getAttribute('data-duration-days');
    var isPresetMatch = (cv !== 'recommended' && cv !== 'overnight'
      && !fromRec && !fromOvernight && String(dur) === cv);
    var isRecMatch = (cv === 'recommended' && fromRec && dur === recDurInfo.days);
    var isOvernightMatch = (cv === 'overnight' && fromOvernight);
    durButtons[d].setAttribute('aria-pressed', (isPresetMatch || isRecMatch || isOvernightMatch) ? 'true' : 'false');
    // ⚡ Quick's stored value (0.1 days) and its label (2-3 h) diverge, so the
    // chip states the derived duration it actually stores (audit). The other
    // duration chips carry the length in their label already.
    if (cv === '0.1' && typeof durButtons[d].setAttribute === 'function') {
      durButtons[d].setAttribute('title',
        tdI18nText('designer.when.chip.quickTitle', 'A 2-3 h outing — this chip stores 0.1 days'));
    }
  }

  // 🛡️ Recommended chips also show their concrete recommended value on the
  // label (not just "Recommended"): the start chip carries the safest
  // departure date/time, the duration chip the safest window's trip label
  // (e.g. 'Day Trip'). Re-derived from the same helpers the tap handlers +
  // tooltip use, so the label, the applied value, and the why-tooltip can
  // never disagree. Runs on every sync — covers mount, presets, chip taps,
  // range pill, Reset, and the weather-refetch re-sync.
  tdRefreshRecommendedChipLabels(canvasEl);
};

// The start chips' derived-value tooltip text — ONE builder for all four, so
// the wording (offense: 'in ~N min' vs a clock time) is decided here rather
// than in four call sites. `iso` comes from tdStartISOForSegment, i.e. the same
// value the chip would write.
function tdStartChipTitle(segment, iso) {
  var ms = Date.parse(iso);
  if (isNaN(ms)) return '';
  if (segment === 'now' || segment === 'today') {
    var mins = Math.max(1, Math.round((ms - Date.now()) / 60000));
    return tdI18nFmt('designer.when.chip.offsetTitle', 'Sets a start ~{min} min from now', { min: mins });
  }
  // Day-pinned chips carry a fixed local time (08:00) — state that, since the
  // chip's label already names the day.
  var parts = String(tdFormatDate(iso)).split(', ');
  var clock = parts.length > 1 ? parts[1] : '';
  return clock
    ? tdI18nFmt('designer.when.chip.clockTitle', 'Sets a start at {time}', { time: clock })
    : '';
}

globalThis.tdRangeValueFromState = function tdRangeValueFromState(state) {
  var value = {};
  if (state && state.startDate) value.startDate = state.startDate;
  if (state && typeof state.durationDays === 'number') {
    value.durationDays = state.durationDays;
  }
  // Carry the SHAPE too, so reopening the picker on an overnight plan shows
  // 🌙 Overnight pressed (the stored fraction alone matches no preset).
  if (state && state.durationSource === 'overnight') value.durationKey = 'overnight';
  return value;
};

globalThis.tdMountInlineRangePicker = function tdMountInlineRangePicker(canvasEl) {
  if (!canvasEl) return;
  var host = canvasEl.querySelector('#td-inline-range-host');
  if (!host) return;
  if (host.getAttribute && host.getAttribute('data-mounted') === '1') return;

  var state = tdGetState();
  var value = tdRangeValueFromState(state);
  var sun = tdBuildSunTimes(state.startDate || tdStartISOForSegment('now'));

  if (typeof window.globalGetTripRangePickerHtml === 'function') {
    host.innerHTML = window.globalGetTripRangePickerHtml({
      prefix: 'td-inline-range', label: tdResolveBadgeText('designer.when.startEnd', 'Start & End'), value: value, sunTimes: sun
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
};

globalThis.tdSeedInlineRangePicker = function tdSeedInlineRangePicker(canvasEl) {
  if (!canvasEl) return;
  var api = canvasEl._tdInlineRangeApi;
  if (!api || typeof api.setValue !== 'function') return;
  var value = tdRangeValueFromState(tdGetState());
  if (value.startDate || typeof value.durationDays === 'number') {
    api.setValue(value);
  }
};

globalThis.tdAnchorRangePopover = function tdAnchorRangePopover(canvasEl) {
  tdAnchorPopoverOver(canvasEl, '#td-inline-range-picker', '#td-range-pill', _tdRangeOverlay);
};

globalThis.tdRestoreRangePopover = function tdRestoreRangePopover() {
  tdRestoreOverlayPopover(_tdRangeOverlay);
};

globalThis.tdOpenInlineRangePicker = function tdOpenInlineRangePicker(canvasEl) {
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
};

globalThis.tdCloseInlineRangePicker = function tdCloseInlineRangePicker(canvasEl) {
  if (!canvasEl) return;
  // Restore the popover to the section FIRST so the canvas lookups below can
  // find it again; tdRestoreRangePopover also forces the closed state.
  tdRestoreRangePopover();
  tdSetInlineHostVisible(canvasEl, '#td-inline-range-picker', false);
  tdSetRangePillExpanded(canvasEl, false);
  tdRestoreChipFocus(canvasEl, '#td-range-pill');
};

globalThis.tdSetRangePillExpanded = function tdSetRangePillExpanded(canvasEl, expanded) {
  if (!canvasEl) return;
  var pill = canvasEl.querySelector('#td-range-pill');
  if (pill && pill.setAttribute) pill.setAttribute('aria-expanded', expanded ? 'true' : 'false');
};

globalThis.tdToggleInlineRangePicker = function tdToggleInlineRangePicker(canvasEl) {
  // Once portaled to <body> the canvas lookup can't see the popover, so the
  // restore snapshot doubles as the open/closed flag in that case; otherwise
  // (phones / no portal) fall back to the hidden attribute as before.
  if (_tdRangeOverlay.restore || !tdInlineHostHidden(canvasEl, '#td-inline-range-picker')) {
    tdCloseInlineRangePicker(canvasEl);
  } else {
    tdOpenInlineRangePicker(canvasEl);
  }
};

globalThis.tdApplyInlineRange = function tdApplyInlineRange(canvasEl, range) {
  if (!canvasEl || !range) return;
  var state = tdGetState();
  // The range picker is an explicit precise pick — clear any 🛡️
  // Recommended intent flags so the chips re-derive from the concrete
  // values only. The pick marks the plan as a CUSTOM start (the 📐 range
  // pill then carries an ✨ Custom prefix chip; quick chips / presets do
  // not). Its duration row can also pick OVERNIGHT, which is a SHAPE rather
  // than a fixed length — carried across as durationSource so the pill, the
  // chips and the end time keep agreeing with the picker.
  state.startSource = 'custom';
  state.durationSource = (range.durationKey === 'overnight') ? 'overnight' : '';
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
    // 3 decimals (1.44-minute granularity), never below the min. 2 decimals is
    // 14.4 minutes per step, which cannot hold the picker's 1-hour floor: a
    // confirmed 1h span (0.042 d) would round to 0.04 d = 57.6 min — shorter
    // than the range the user just confirmed and below DURATION_MIN itself.
    state.durationDays = Math.max(DURATION_MIN, Math.round(range.durationDays * 1000) / 1000);
  }
  tdCloseInlineRangePicker(canvasEl);
  tdSyncWhenChips(canvasEl);
  tdRefreshWhenSummary(canvasEl);
  tdRefreshCompletion(canvasEl, state);
  tdScheduleInspectorRefresh(canvasEl);
};

globalThis.tdWireRangePicker = function tdWireRangePicker(canvasEl) {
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
        // #td-elevation-pill joins the two existing pills: an outside click that
        // keeps the gain popover open would leave a fixed-position panel
        // hovering over the form with no way to dismiss it.
        && target.closest('.td-inline-picker, #td-range-pill, #td-distance-pill, #td-elevation-pill');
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
};

globalThis.tdUnwireRangePicker = function tdUnwireRangePicker(canvasEl) {
  if (!canvasEl || !canvasEl._tdInlineDocWired) return;
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    if (canvasEl._tdInlineDocClick) document.removeEventListener('click', canvasEl._tdInlineDocClick);
    if (canvasEl._tdInlineDocKeydown) document.removeEventListener('keydown', canvasEl._tdInlineDocKeydown);
  }
  canvasEl._tdInlineDocWired = false;
  canvasEl._tdInlineDocClick = null;
  canvasEl._tdInlineDocKeydown = null;
};

globalThis.tdWireWhen = function tdWireWhen(canvasEl) {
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
        if (raw === 'overnight') {
          // 🌙 Overnight: back at tomorrow's sunrise. The stored length is the
          // distance to that moment (so the countdown/envelope stay honest)
          // and the 'overnight' source is what makes it a SHAPE everywhere
          // else — chips, pill label, end time.
          tdSetDuration(canvasEl, tdOvernightDays(tdGetState()), 'overnight');
          tdRefreshWhenSummary(canvasEl);
          tdHideRecommendedTip(canvasEl);
          return;
        }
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
};

/**
 * THE TRIP'S PLANNED END — one rule, every surface. The When pill and the
 * Conditions card's trip range both state the same window, and an overnight
 * plan (user request) must read its NEXT-MORNING return on both: they used to
 * carry private copies of this maths, and the range copy derived the end from
 * `start + durationDays` — which for an overnight is the rounded fractional
 * distance to sunrise, so the two surfaces disagreed by a few minutes and the
 * recommended-return pill (a third copy) could even land BEFORE the trip
 * started.
 *
 * Shapes: an overnight plan ends at the next day's sunrise (see
 * tdOvernightEndDate — "back as soon as the sun is up"); a sub-day plan ends
 * at start + its hours; a day trip ends half an hour inside the start day's
 * daylight; a multi-day trip ends the same way on its OWN last day.
 *
 * Returns a Date, or null when the plan is not yet sized.
 */
/**
 * THE WINDOW DOES NOT END BEFORE THE PLAN LEAVES CAMP (user report 2026-11-18:
 * a window that stopped at 08:24 on a plan whose own itinerary breaks camp at
 * 09:50, so the Active Trip log promised the homecoming above the camp-out it
 * depends on). Every camp departure is derived FROM this window
 * (`deriveItinerarySchedule` leaves at end − travel and clamps to the end), so
 * a stated departure LATER than the window is the plan disagreeing with the
 * window — and the window is the stale half, because it was sized before the
 * night.
 */
globalThis.tdPlanStatedCampDeparture = function tdPlanStatedCampDeparture(state) {
  if (!state || typeof state !== 'object') return 0;
  var sched = state.itinerarySchedule;
  if (!sched || typeof sched !== 'object') return 0;
  var camps = Array.isArray(sched.overnightCamps) ? sched.overnightCamps : [];
  var latest = 0;
  for (var i = 0; i < camps.length; i++) {
    var c = camps[i];
    var ms = (c && c.plannedDepartAt) ? Date.parse(c.plannedDepartAt) : NaN;
    if (isFinite(ms) && ms > latest) latest = ms;
  }
  return latest;
};

/**
 * ...and the clamp can only move an end OUT. A schedule whose arrival is
 * EARLIER than the window (the stale-schedule case TripRoute/TripDialer guard
 * against) never pulls the trip in; no schedule, no camps, or no stated
 * departure leaves the shape's own end untouched.
 */
globalThis.tdClampEndToStatedPlan = function tdClampEndToStatedPlan(state, end) {
  if (!end || typeof end.getTime !== 'function' || isNaN(end.getTime())) return end;
  var stated = tdPlanStatedCampDeparture(state);
  if (!(stated > 0) || stated <= end.getTime()) return end;
  // AN AUTHORED DEPARTURE SIZES THE TRIP; A DERIVED ONE DOES NOT.
  //
  // A generated schedule (`_derived: true`, both derivations stamp it) is a
  // guess built FROM this window, so it must never be the thing that sizes the
  // window: a two-day trip whose own itinerary was generated with two camp
  // nights answered "back Dec 7 07:00" and the Active Trip's Trip conditions
  // dialog printed a window a whole night longer than the trip (user report
  // 2026-12-05: "here it says Dec 5 · 19:55 → Dec 7 · 07:00 but the correct
  // window is Dec 5 19:55 → Dec 6 17:26"). The shape's end stands.
  //
  // A schedule the user authored (no `_derived`) still wins, exactly as before:
  // that is the 2026-11-18 case (a plan that breaks camp at 09:50 under a
  // window that stopped at 08:24 — the window was the stale half).
  var sched = (state && typeof state === 'object') ? state.itinerarySchedule : null;
  if (sched && typeof sched === 'object' && sched._derived === true) return end;
  return new Date(stated);
};

/**
 * Is this trip an OVERNIGHT plan? One predicate, because the shape travels
 * under more than one name: `durationSource` is what the When pill writes,
 * `tripType` is what the boot patch writes, and the legacy aliases are what a
 * restored trip record carries (`trip-itinerary-schedule` reads the same list).
 *
 * Reading only `durationSource` was how ONE overnight trip got two windows:
 * a surface whose state had been restored without that field graded the plan
 * as a DAY trip and ended it at the same evening's sunset — the Conditions
 * card's "Dec 7 08:00 → Dec 7 17:26" beside the Trip conditions dialog's
 * "Dec 7 08:00 → Dec 8 08:35" for a trip the dialog itself called "Overnight"
 * (user report 2026-12-06: "but here the trip window is wrong").
 */
globalThis.tdIsOvernightShape = function tdIsOvernightShape(state) {
  if (!state || typeof state !== 'object') return false;
  return state.durationSource === 'overnight'
    || state.tripType === 'overnight'
    || state.duration === 'overnight'
    || state.isOvernight === true
    || state.stayOvernight === true;
};

globalThis.tdTripEndDate = function tdTripEndDate(state) {
  if (!state || !state.startDate) return null;
  if (typeof state.durationDays !== 'number' || !(state.durationDays > 0)) return null;
  var start = new Date(state.startDate);
  if (isNaN(start.getTime())) return null;
  var dur = Number(state.durationDays);
  if (tdIsOvernightShape(state)) return tdClampEndToStatedPlan(state, tdOvernightEndDate(start));
  if (dur < 1) return tdClampEndToStatedPlan(state, new Date(start.getTime() + dur * 86400000));
  var sun = function (d) {
    var s = (typeof tdComputeSunTimes === 'function') ? tdComputeSunTimes(d) : null;
    var sunset = (s && typeof s.sunset === 'number') ? s.sunset : 18 * 60 + 30;
    return sunset - 30;
  };
  if (dur <= 1 || Math.round(dur) === 1) {
    var endMin = sun(start);
    var startMin = start.getHours() * 60 + start.getMinutes();
    var sunsetMin = endMin + 30;
    if (endMin <= startMin) {
      if (startMin < sunsetMin) endMin = sunsetMin;
      else endMin = Math.min(1439, startMin + 60);
    }
    return tdClampEndToStatedPlan(state, new Date(start.getFullYear(), start.getMonth(), start.getDate(),
      Math.floor(endMin / 60), endMin % 60, 0, 0));
  }
  var lastDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + (Math.round(dur) - 1));
  var endLastMin = sun(lastDay);
  return tdClampEndToStatedPlan(state, new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate(),
    Math.floor(endLastMin / 60), endLastMin % 60, 0, 0));
};

/**
 * OVERNIGHT (user request) — the moment such a plan ends: the NEXT day's
 * sunrise, in local time. Read from the ONE canonical sun calculator
 * (TripTimeAdvisor.sunTimesFor via tdComputeSunTimes), the same seam the
 * topbar pill and the Conditions card use, so "back at sunrise" cannot mean
 * three different clock times.
 */
globalThis.tdOvernightEndDate = function tdOvernightEndDate(fromDate) {
  var base = (fromDate instanceof Date) ? fromDate : new Date(fromDate);
  if (isNaN(base.getTime())) base = new Date();
  var nextDay = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 1);
  var sun = (typeof tdComputeSunTimes === 'function') ? tdComputeSunTimes(nextDay) : null;
  // No calculator (partial boot) → a plain 07:00 default; never NaN.
  var riseMin = (sun && typeof sun.sunrise === 'number' && isFinite(sun.sunrise))
    ? sun.sunrise : 7 * 60;
  return new Date(nextDay.getFullYear(), nextDay.getMonth(), nextDay.getDate(),
    Math.floor(riseMin / 60), Math.round(riseMin % 60), 0, 0);
};

/**
 * The stored LENGTH of an overnight plan: the fractional days from the trip's
 * start to that sunrise (2 dp). Stored as a duration so every existing surface
 * (hero countdown, envelope, gear advice, the summary bar) keeps working off
 * one number; the trip's SHAPE travels separately as
 * state.durationSource === 'overnight'.
 */
globalThis.tdOvernightDays = function tdOvernightDays(state) {
  var start = (state && state.startDate) ? new Date(state.startDate) : new Date();
  if (isNaN(start.getTime())) start = new Date();
  var end = tdOvernightEndDate(start);
  var days = (end.getTime() - start.getTime()) / 86400000;
  return Math.max(DURATION_MIN, Math.round(days * 100) / 100);
};

globalThis.tdSetDuration = function tdSetDuration(canvasEl, days, source) {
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
    // Recommended click → only the 🛡️ chip presses; an overnight plan → only
    // the 🌙 chip (its stored length is a fractional number that matches no
    // preset, so a value match would press nothing at all); any other source
    // → exact preset match. (The source param keeps this direct loop from
    // clobbering the store-emit sync result.)
    var pressed;
    if (source === 'recommended') pressed = chipDays === 'recommended';
    else if (source === 'overnight') pressed = chipDays === 'overnight';
    else pressed = chipDays !== 'overnight' && String(days) === chipDays;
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
    // `source` rides along, or an overnight plan's fractional stored length
    // reads as "Quick Trip" here while every other surface says Overnight.
    lblEl.textContent = tdDurationLabel(days, source);
  }
  tdRefreshCompletion(canvasEl, state);
  // P3.2: debounced inspector refresh.
  tdScheduleInspectorRefresh(canvasEl);
};

/**
 * The trip's TYPE in ONE place — icon, label, and whether the LABEL already
 * counts the length. An overnight plan is a SHAPE, not a length: its stored
 * fraction (the distance to tomorrow's sunrise) would otherwise be labelled off
 * the quick / day / multi-day ladder, so its label wins first (and carries the
 * 🌙 inside the dictionary value, like the chips do). The pill's type chip, the
 * summary row, the section peek and the duration readout all read this, so an
 * icon can never sit beside a label from a different rung.
 *
 * `statesLength` is the flag a caller reads to know that a duration tail would
 * only REPEAT the label — 'Day Trip' means one day and '2-Day Trip' two — the
 * same property the canonical chip component exposes
 * (TripSummaryChips.formatDurationType), so the designer's pill and the chips
 * drop the tail for the same trips.
 */
globalThis.tdDurationTypeInfo = function tdDurationTypeInfo(days, source) {
  if (source === 'overnight') {
    return { icon: '', statesLength: false,
      label: tdResolveBadgeText('designer.when.duration.overnight', '🌙 Overnight') };
  }
  if (days < 1) {
    return { icon: '\u26A1', statesLength: false,
      label: tdResolveBadgeText('designer.when.duration.quick', 'Quick Trip') };
  }
  if (days <= 1) {
    return { icon: '\u{1F97E}', statesLength: true,
      label: tdResolveBadgeText('designer.when.duration.daytrip', 'Day Trip') };
  }
  if (days <= 2) {
    return { icon: '\u26FA', statesLength: true,
      label: tdResolveBadgeText('designer.when.duration.2day', '2-Day Trip') };
  }
  if (days <= 4) {
    return { icon: '\u{1F3D4}\uFE0F', statesLength: false,
      label: tdResolveBadgeText('designer.when.duration.multiday', 'Multi-Day Trek') };
  }
  return { icon: '\u{1F9ED}', statesLength: false,
    label: tdResolveBadgeText('designer.when.duration.extended', 'Extended Trek') };
};

globalThis.tdDurationLabel = function tdDurationLabel(days, source) {
  return tdDurationTypeInfo(days, source).label;
};

// The departure-day fields the route derivation accepts (startMin/sunsetMin):
// its own sun seam decides where the day ends, so the designer never repeats
// the pacing model — it only says WHEN the plan leaves (user request
// 2026-11-18: Best return must respect the chosen departure time).
globalThis.tdDepartureDayFields = function tdDepartureDayFields(state) {
  try {
    if (!state || !state.startDate || typeof tdComputeSunTimes !== 'function') return null;
    var d = new Date(state.startDate);
    if (isNaN(d.getTime())) return null;
    var sun = tdComputeSunTimes(d);
    if (!sun || !isFinite(sun.sunset)) return null;
    // DAY ONE'S OWN END, when the trip ends on the same calendar day the plan
    // departs: the range pill prints this window, so the feasibility verdict has
    // to grade the same one (a 23:25 -> 23:59 day trip has 34 m of window, not a
    // walking day). A later end date is left out: the multi-day arithmetic
    // already pays for the nights, and a second clamp there would under-count it.
    var endISO = (typeof tdTripEndDate === 'function') ? tdTripEndDate(state) : '';
    var endMin = null;
    if (endISO) {
      var e = new Date(endISO);
      if (!isNaN(e.getTime())
        && e.getFullYear() === d.getFullYear()
        && e.getMonth() === d.getMonth()
        && e.getDate() === d.getDate()) {
        endMin = e.getHours() * 60 + e.getMinutes();
      }
    }
    return {
      startMin: d.getHours() * 60 + d.getMinutes(),
      sunsetMin: Number(sun.sunset),
      endMin: endMin
    };
  } catch (_) { return null; }
};

// WHAT A SUGGESTED CHIP'S NUMBERS DEPEND ON (user request 2026-11-18: "re-fit
// the suggested ideas when the departure time changes, so a late start re-caps
// them live"). Only the departure matters to the fit: it decides how much of
// day one is walkable. The row compares this stamp on every state change and
// re-renders only when it actually moved.
globalThis.tdIdeasRefitStamp = function tdIdeasRefitStamp(state) {
  if (!state) return '';
  return String(state.startDate || '');
};

// A DRAFT HANDED OVER BY AN IDEAS SURFACE gets the same fit as the row
// (user request 2026-11-18: "check the Inspiration ideas panel's own chips for
// the same unfeseable-parameter risk"). The panel's "Create plan" button builds
// its own draft and hands it straight to the designer, bypassing the row's
// render-time fit — so the seed arrives with whatever distance the idea states.
// This resolves the draft's distance through the canonical alias family first
// (a seed may carry km/distanceKm, not `distance`) and writes the capped value
// back in the designer's own field.
globalThis.tdFitIdeaDraft = function tdFitIdeaDraft(draft) {
  if (!draft || typeof tdFitSuggestedIdea !== 'function') return draft;
  var km = Number(draft.distance);
  if (!(km > 0)) {
    var tdDist = (typeof window !== 'undefined' && window.TripDistance) || null;
    if (tdDist && typeof tdDist.km === 'function') {
      try { km = Number(tdDist.km(draft, { fallback: 0 })) || 0; } catch (_) { km = 0; }
    }
  }
  if (!(km > 0)) return draft;
  var fitted = tdFitSuggestedIdea({
    activity: draft.activity,
    durationDays: draft.durationDays,
    distance: km,
    ascent: draft.ascent,
    intensity: draft.intensity,
    roundTrip: !!draft.roundTrip
  });
  var capped = fitted && Number(fitted.distance);
  if (capped > 0 && capped < km) {
    draft.distance = capped;
    if (typeof draft.distanceKm === 'number') draft.distanceKm = capped;
    if (typeof draft.km === 'number') draft.km = capped;
  }
  return draft;
};

// SUGGESTED IDEAS MUST BE TAKEABLE TRIPS (user request 2026-11-18: "make sure
// all the suggested ideas and its parametres won't make the trip unfeseable").
// Every chip states activity · duration · distance, and the row applies those
// numbers verbatim — so an idea whose distance cannot fit its own window became
// an impossible plan the moment it was picked. The ONE route derivation already
// answers "does this window hold this route": this caps the idea's DISTANCE at
// the largest whole kilometre it holds, keeping the duration the idea is about.
// A fitting idea is returned untouched, and an unusable departure (already past
// sunset) is ignored rather than shrinking every idea to nothing.
globalThis.tdFitSuggestedIdea = function tdFitSuggestedIdea(idea) {
  if (!idea) return idea;
  var km = Number(idea.distance);
  var days = Number(idea.durationDays);
  if (!(km > 0) || !(days > 0)) return idea;
  if (typeof window === 'undefined' || typeof window.atRouteFeasibility !== 'function') return idea;
  var _st = (typeof tdGetState === 'function') ? tdGetState() : null;
  var dep = (typeof tdDepartureDayFields === 'function') ? tdDepartureDayFields(_st) : null;
  var base = {
    activity: idea.activity,
    durationDays: days,
    ascent: idea.ascent,
    intensity: idea.intensity,
    roundTrip: !!idea.roundTrip
  };
  var probe = function (distance) {
    return window.atRouteFeasibility(Object.assign({}, base, { distance: distance }, dep || {}));
  };
  var check = probe(km);
  if (!check || !check.canScore || check.verdict !== 'infeasible') return idea;
  if (dep) {
    var dayOne = probe(1);
    if (!dayOne || !dayOne.canScore || !(Number(dayOne.availableMin) > 0)) {
      dep = null;
      check = probe(km);
      if (!check || !check.canScore || check.verdict !== 'infeasible') return idea;
    }
  }
  // Feasibility is monotone in distance, so the largest fitting kilometre is a
  // binary search rather than a walk down from the stated number.
  var lo = 1;
  var hi = Math.floor(km);
  var best = 0;
  while (lo <= hi) {
    var mid = Math.floor((lo + hi) / 2);
    var c = probe(mid);
    if (c && c.canScore && c.verdict !== 'infeasible') { best = mid; lo = mid + 1; }
    else hi = mid - 1;
  }
  if (!(best > 0)) return idea;
  idea.distance = best;
  // The chip's caption is generated from the shape, so it has to STATE the
  // capped number — otherwise the chip says 40 km and applies 20.
  if (typeof tdSuggestedChipDesc === 'function') {
    try {
      idea.desc = tdSuggestedChipDesc(idea.activity, days, best, idea.roundTrip);
    } catch (_) { /* the archetype caption stands */ }
  }
  return idea;
};

globalThis.tdRecommendedDurationInfo = function tdRecommendedDurationInfo(state) {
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
  // DISTANCE FLOOR (user request 2026-11-18: "suggest to use the BEST RETURN
  // option. should make the trip realistic"): the window above is chosen from
  // the activity and the daylight alone, so a 52 km hike was recommended as a
  // DAY TRIP it cannot hold — and pressing it made the plan look fine while the
  // route was still impossible. Ask the ONE feasibility derivation how much
  // time the route needs and never recommend less. The current answer stands
  // when the route already fits (or cannot be scored); only an impossible one
  // is widened, one day at a time, up to a two-week ceiling.
  var _km = 0;
  try {
    if (typeof tdTripDistanceLabel === 'function' && typeof tdTripDistanceLabel.km === 'function') {
      _km = Number(tdTripDistanceLabel.km(state)) || 0;
    } else if (state) {
      _km = Number(state.distance) || 0;
    }
  } catch (_) { _km = 0; }
  if (_km > 0 && typeof window !== 'undefined' && typeof window.atRouteFeasibility === 'function') {
    try {
      var _draft = {
        distance: _km,
        activity: activity,
        ascent: state && state.ascent,
        intensity: state && state.intensity,
        roundTrip: !!(state && state.roundTrip),
        durationDays: days
      };
      // The chosen departure decides how much of the first day is walkable, so
      // a widening that assumes a full first day is not a recommendation the
      // plan can hold (user request 2026-11-18). The derivation owns the
      // arithmetic; this only tells it when the trip leaves.
      var _dep = tdDepartureDayFields(state);
      if (_dep) Object.assign(_draft, _dep);
      var _initial = window.atRouteFeasibility(_draft);
      if (_initial && _initial.canScore && _initial.verdict === 'infeasible') {
        for (var _n = Math.max(1, Math.ceil(Number(days) || 1)); _n <= 14; _n++) {
          var _probe = window.atRouteFeasibility(Object.assign({}, _draft, { durationDays: _n }));
          if (_probe && _probe.canScore && _probe.verdict === 'ok') {
            days = _n;
            reason = tdI18nFmt('designer.when.rec.durRoute', 'Sized to the route \u2014 {label} of walking',
              { label: tdDurationLabel(days) });
            break;
          }
        }
      }
    } catch (_) { /* the daylight answer stands */ }
  }
  return { days: days, label: tdDurationLabel(days), reason: reason };
};
