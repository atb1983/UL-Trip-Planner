/* inspector.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
/** A temperature range through the shared formatter (envelope.mjs), which is
 *  the one place that knows a tight en dash between two MINUS signs reads as a
 *  doubled dash ("-3–-1°C", user report). The fallback keeps the same rule so
 *  the inspector never invents its own typography when the module is absent. */
function _tdTempRange(lo, hi, unit) {
  var hasUnit = (typeof unit === 'string');
  if (typeof globalThis.tdFormatTempRange === 'function') {
    return globalThis.tdFormatTempRange(lo, hi, hasUnit ? { unit: unit } : undefined);
  }
  var u = hasUnit ? unit : '°C';
  var loN = Number(lo);
  var hiN = Number(hi);
  if (!isFinite(loN) || !isFinite(hiN)) return '';
  var loS = String(Math.round(loN));
  var hiS = String(Math.round(hiN));
  if (loS === hiS) return loS + u;
  return loS + ((loN < 0 || hiN < 0) ? ' to ' : '\u2013') + hiS + u;
}

globalThis.tdBuildTripPreview = function tdBuildTripPreview(state) {
  if (!state) return '';
  var _t = (typeof tdI18nText === 'function') ? tdI18nText : function (k, f) { return f == null ? k : f; };
  var parts = [];
  var activity = state.activity;
  var intensity = tdIntensityFor(state);
  var hasNamedActivity = !!(activity && (activity !== 'custom' || (state.customActivityName || '').trim()));
  if (hasNamedActivity) {
    var activityName = (activity !== 'custom')
      ? (ACTIVITY_DISPLAY_NAMES[activity] || activity)
      : state.customActivityName.toLowerCase();
    var adj = INTENSITY_ADJECTIVES[intensity] || '';
    parts.push(_t('designer.preview.a', 'A') + ' <span class="tp-accent" data-field="activity">' +
      (adj ? tdEscapeHtml(adj) + ' ' : '') + tdEscapeHtml(activityName) + '</span>');
  } else {
    parts.push(_t('designer.preview.a', 'A') + ' <span class="tp-accent" data-field="activity">' + _t('designer.preview.trip', 'trip') + '</span>');
  }
  var originDisplay = tdOriginLabel(state) || null;
  if (originDisplay) {
    parts.push(_t('designer.preview.from', 'from') + ' <span class="tp-accent" data-field="origin">' + tdEscapeHtml(originDisplay) + '</span>');
  }
  var destDisplay = (state.destinationName && !tdLooksLikeCoords(state.destinationName))
    ? state.destinationName
    : ((state.destination && !tdLooksLikeCoords(state.destination)) ? state.destination : null);
  if (destDisplay) {
    parts.push(_t('designer.preview.to', 'to') + ' <span class="tp-accent" data-field="destination">' + tdEscapeHtml(destDisplay) + '</span>');
  }
  if (state.startDate) {
    try {
      var d = new Date(state.startDate);
      if (!isNaN(d.getTime())) {
        var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        try {
          var loc = (typeof globalThis !== 'undefined' && globalThis.tdI18nLocale) ? globalThis.tdI18nLocale() : '';
          var mraw = _t('designer.preview.monthsShort', '');
          if (mraw && mraw !== 'designer.preview.monthsShort' && String(mraw).indexOf(',') !== -1) months = String(mraw).split(',');
          else if (loc === 'es') months = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
        } catch (_) {}
        parts.push(_t('designer.preview.starting', 'starting') + ' <span class="tp-accent" data-field="start">' + months[d.getMonth()] + ' ' + d.getDate() + '</span>');
        var rel = tdRelativeStart(state.startDate);
        if (rel && rel !== '\u2014') {
          parts.push('<span class="tp-rel">\u00b7 ' + tdEscapeHtml(rel) + '</span>');
        }
      }
    } catch (_) { /* best-effort */ }
  }
  var durLabel = (typeof tdFormatDuration === 'function') ? tdFormatDuration(state.durationDays) : '';
  if (durLabel && typeof state.durationDays === 'number' && state.durationDays >= 1) {
    parts.push(_t('designer.preview.for', 'for') + ' <span class="tp-accent" data-field="duration">' + tdEscapeHtml(durLabel) + '</span>');
  }
  if (parts.length === 0) return '';
  return parts.join(' ') + '.';
};

globalThis.tdRefreshTripPreview = function tdRefreshTripPreview(canvasEl, state) {
  if (!canvasEl) return;
  var el = canvasEl.querySelector('#trip-preview');
  if (!el) return;
  var html = tdBuildTripPreview(state);
  el.innerHTML = html;
  // Re-trigger CSS animation on content change.
  el.style.animation = 'none';
  void el.offsetHeight;
  el.style.animation = '';
};

globalThis.tdReapplyPreviewFlashes = function tdReapplyPreviewFlashes(canvasEl) {
  if (!canvasEl) return;
  var now = Date.now();
  var live = [];
  for (var i = 0; i < tdLastChangedFields.length; i++) {
    var f = tdLastChangedFields[i];
    if (now - (tdFlashTimestamps[f] || 0) < 3200) live.push(f);
  }
  if (live.length) tdFlashElementSet(canvasEl, live, 'all');
};

globalThis.tdRefreshCompletion = function tdRefreshCompletion(canvasEl, state) {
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
  // Journey band: the stage it states is readiness, so it moves with the
  // deploy CTA (tdRefreshPrepSteps reads the same predicate the button does).
  tdRefreshPrepSteps(canvasEl, state);
  // Collapsed-section quick peeks — keep the header summaries in step
  // with state on every change (fills before the badge pass below).
  tdRefreshSectionPeeks(canvasEl, state);
  tdRefreshTrendsAndChips(canvasEl, state);
  // Trip preview sentence is debounced via tdScheduleInspectorRefresh
  // to prevent jitter on every keystroke.
  // Every "is this field answered?" answer comes from the ONE rule
  // (tdFieldFilled, required.mjs) so a section badge can never claim `✓ Set`
  // while the summary counter below it still counts the field as missing —
  // the reported case was an unnamed CUSTOM activity (the badge said set, the
  // counter said 4/5 required). The strip's own extras keep a plain truthiness
  // read: they are status readouts, not the required-field question.
  const filled = {
    origin: tdFieldFilled(state, 'origin'),
    destination: tdFieldFilled(state, 'destination'), // optional — never blocks
    activity: tdFieldFilled(state, 'activity'),
    crew: tdFieldFilled(state, 'crew'),
    startDate: tdFieldFilled(state, 'startDate'),
    durationDays: tdFieldFilled(state, 'durationDays'),
    forecastSource: !!state.forecastSource,
    apikey: tdHasOpenWeatherKey(),
  };
  // Status strip chips. Skip fields whose parent section is hidden
  // (plugin-driven dynamic sections).
  var hiddenFields = [];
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
      // A badge states an EXCEPTION, never a success. "✓ Set" / "✓ Origin
      // set" / "2 selected" were four green pills down one column restating
      // what the reader can already see three other ways: the section's own
      // green accent bar, the peek beside the title, and the row in the rail's
      // Plan Review. The two states left are the ones that need an action — a
      // required field still missing, and a start that is in the past (with its
      // Fix button right beside it).
      let badgeText = '';
      if (whenPast) {
        badgeText = tdResolveBadgeText('designer.badge.pastStart', '\u23F0 In the past');
      } else if (attentionOn) {
        badgeText = tdResolveBadgeText('designer.badge.required', 'Required');
      }
      // User request: a section with NO data must not carry a fake "Set"
      // badge — empty badges are hidden entirely (the peek + red accent
      // bar already signal "pending").
      badge.textContent = badgeText;
      badge.style.display = badgeText ? '' : 'none';
      // Past-start Fix beside that badge (user request: the button "to the left
      // of" the ⏰ In the past badge): the header states the problem, so it owes
      // the one-tap repair — which lived only in the hero start pill and the Trip
      // Summary row, i.e. two surfaces away from the header a user reads while the
      // section is collapsed. `whenPast` is the SAME flag that just chose the
      // badge copy, so the two can never disagree about whether the start is past.
      if (sec === 'when') {
        const headerFix = canvasEl.querySelector('#td-when-badge-fix');
        if (headerFix) {
          headerFix.hidden = !whenPast;
          if (!headerFix._tdWired) {
            headerFix._tdWired = true;
            headerFix.addEventListener('click', function (ev) {
              // Not the section's disclosure — the header itself is a
              // role="button"; wiring.mjs also ignores clicks/keydowns that land
              // on a button inside a header, and this keeps the intent explicit.
              if (ev && ev.stopPropagation) ev.stopPropagation();
              // The CANVAS, not whichever root this pass was handed: a Fix
              // pressed while the inspector owns the render must still repair
              // the canvas-side hero + badge (the foreign-root lesson the
              // distance pill already paid for).
              const cEl = (typeof document !== 'undefined' && typeof document.getElementById === 'function')
                ? (document.getElementById('shell-canvas') || canvasEl) : canvasEl;
              if (typeof window !== 'undefined' && typeof window.tdFixPastStart === 'function') {
                window.tdFixPastStart(cEl);
              }
            });
          }
        }
      }
    }
  }
  // Details is optional, so it has no required state to report and therefore no
  // badge: the peek already shows the trip name ("Outing in ciudad real"). The
  // span stays as the section's badge slot (the header layout reserves it) and
  // is kept empty.
  const detailsBadge = canvasEl.querySelector('[data-badge="details"]');
  if (detailsBadge) {
    detailsBadge.textContent = '';
    detailsBadge.style.display = 'none';
    detailsBadge.classList.remove('complete');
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

  // ── Readiness indicator (minimal) ────────────────────────────
  var ring = canvasEl.querySelector('#td-hero-ring');
  if (ring) {
    var ringNum = canvasEl.querySelector('#td-hero-ring-num');
    if (ringNum) {
      ringNum.innerHTML = String(complete) + '<span class="td-ready-total">/' + String(total) + '</span>';
    }
    var readyAria = tdResolveBadgeText('designer.hero.aria', 'Completion progress');
    var titleText = complete + ' of ' + total + ' required fields complete';
    if (ring.setAttribute) {
      ring.setAttribute('aria-label', readyAria + ': ' + titleText);
      ring.setAttribute('title', titleText);
    }
    if (ring.classList) ring.classList.toggle('complete', complete >= total);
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
    // EVERY OUTSTANDING REQUIRED FIELD DISABLES THE CTA — a past start is no
    // exception (user report: the bar said "3 of 4 required fields to go —
    // missing: start date" while the green CTA still looked tappable). The old
    // exception kept the button enabled so its explanatory toast could run, but
    // a disabled control is only silent when nothing describes it: the hint
    // below NAMES each missing field as a jump chip and this button points at
    // it with `aria-describedby` while the trip is incomplete, so locking the
    // CTA now explains itself instead of swallowing the press.
    var tappable = all;
    if (createBtn) {
      if (tappable) { createBtn.removeAttribute('aria-disabled'); createBtn.disabled = false; }
      else { createBtn.setAttribute('aria-disabled', 'true'); createBtn.disabled = true; }
    }
    if (stickyBtn) {
      if (tappable) { stickyBtn.removeAttribute('aria-disabled'); stickyBtn.disabled = false; }
      else { stickyBtn.setAttribute('aria-disabled', 'true'); stickyBtn.disabled = true; }
      // The hint below IS this CTA's explanation, so the button names it
      // (TD-M1) — while the trip is still incomplete, INCLUDING the past-start
      // case: the button is disabled there (a past start is a required field in
      // an invalid state), so the hint's named missing-field chip is the only
      // thing that explains the lock. Once every required field is set the hint
      // flips to the ready line, which DESCRIBES the button instead of
      // explaining it, so the reference is dropped rather than left pointing at
      // a celebratory string.
      //
      // Scope note: the strip's own #td-btn-create is NOT pointed at this
      // live region. It sits beside the progress label that already states
      // the count, and a second control referencing the same region only
      // duplicates the announcement (the sticky bar is the always-visible
      // CTA the hint belongs to).
      if (allDone) stickyBtn.removeAttribute('aria-describedby');
      else stickyBtn.setAttribute('aria-describedby', 'td-sticky-hint');

      // Label: always "CREATE TRIP" for the deploy CTA. If offline data still
      // needs caching, the create flow starts caching in the background and
      // reports progress via the shared bottom-right progress pill instead of
      // changing/blocking this button.
      try {
        var busy = stickyBtn.getAttribute('aria-busy') === 'true';
        if (!busy && !tdEditModeActive) {
          var labelKey = 'designer.action.create';
          var labelFallback = 'CREATE TRIP';
          stickyBtn.textContent = tdResolveBadgeText(labelKey, labelFallback);
          stickyBtn.setAttribute('data-i18n', labelKey);
        }
      } catch (_) { /* label is best-effort */ }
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
      // "Has a starting point" is the SAME question the Trip Summary's
      // 📍 row answers, so it resolves through the same owner: a start can
      // arrive as a raw value, a place name, stored lat/lon, or the home
      // label (auto-detect). Testing `state.origin` alone missed every
      // coord/name-shaped start, so the bar kept demanding a start point
      // the user could already see on the row above it.
      var _originSet = false;
      try {
        _originSet = !!(state && typeof tdOriginLabel === 'function' && tdOriginLabel(state));
      } catch (_) {
        _originSet = !!(state && state.origin && String(state.origin).trim());
      }
      var missingEntries = [];
      var missingTemplate = '';
      if (!tdStartingPointChosen && !_originSet) {
        // Preset-first: no starting point yet — guide the first decision.
        hint = tdResolveBadgeText('designer.sticky.gate', 'Pick a starting point to begin');
      } else if (allDone) {
        hint = tdResolveBadgeText('designer.sticky.ready', 'All set — launch your trip');
      } else {
        // `{done}` counts TO the total — the sentence reads "1 of 5 to go", so
        // it carries what is OUTSTANDING. It used to carry `complete`, which
        // printed "4 of 5 required fields to go — missing: activity" on a trip
        // with one field left: the number and the list beside it disagreed.
        hint = tdResolveBadgeText('designer.sticky.hint', '{done} of {total} required fields to go')
          .replace('{done}', String(Math.max(0, total - complete)))
          .replace('{total}', String(total));
        // NAME the outstanding fields, not just their number (TD-M1):
        // "2 of 5 required fields to go" answered "why is CREATE TRIP
        // locked?" with a score. The names come from the same pair the
        // count does — tdGetActiveRequiredFields() filtered by
        // tdFieldFilled — so the list can never disagree with the number
        // printed in front of it, and a name is never repeated (a missing
        // start date AND duration are two fields in one When section; the
        // list names two, not one section twice). Each name is also a button
        // that takes the user to that field (see _tdRenderStickyHint).
        missingEntries = (typeof tdMissingRequiredFieldEntries === 'function')
          ? tdMissingRequiredFieldEntries(state) : [];
        if (missingEntries.length) {
          missingTemplate = tdResolveBadgeText('designer.sticky.missing', ' — missing: {fields}');
        }
      }
      // Idempotent render (signature-keyed inside) — avoids pointless live-region
      // churn + DOM mutations when the refresh runs on every form change.
      _tdRenderStickyHint(canvasEl, stickyHint, hint, missingEntries, missingTemplate);
      stickyHint.classList.toggle('ready', allDone && (tdStartingPointChosen || _originSet));
      // ONE secondary block under the CTA when ready: clear next step + optional
      // offline cache note. Kept compact and readable with stroke icons.
      var stickyNext = canvasEl.querySelector('#td-sticky-next');
      var cacheHint = '';
      if (allDone) {
        try {
          if (typeof tdGetPendingOfflineCacheHint === 'function') {
            cacheHint = tdGetPendingOfflineCacheHint(state, canvasEl) || '';
          }
        } catch (_) { cacheHint = ''; }
      }
      if (stickyNext) {
        var nextBase = tdResolveBadgeText('designer.action.nextStepsHint', 'Next: check weather & forecast');
        var esc = (typeof tdEsc === 'function') ? tdEsc : function (s) {
          return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        };
        var weatherSvg = '<svg class="td-sticky-next-ico ul-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17.5 19H9a5 5 0 1 1 1.1-9.9A7 7 0 0 1 23 12.5 5.5 5.5 0 0 1 17.5 19z"></path></svg>';
        var cacheSvg = '<svg class="td-sticky-next-ico ul-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M5 21h14"></path></svg>';
        // Detected trip facts the Gear Manager will act on (user request): an
        // overnight plan adds sleep/shelter gear, a pet companion adds their
        // kit. Stated only when the Gear Manager is on — with it off there is
        // no pack to promise. The decisions live in tdStickyNextNotices.
        var gearNotices = [];
        try {
          if (typeof tdStickyNextNotices === 'function') gearNotices = tdStickyNextNotices(state) || [];
        } catch (_) { gearNotices = []; }
        var tentSvg = '<svg class="td-sticky-next-ico ul-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4.5 2.5 20h19L12 4.5z"></path><path d="M12 12.5 8.5 20h7L12 12.5z"></path></svg>';
        var pawSvg = '<svg class="td-sticky-next-ico ul-ico-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><ellipse cx="7" cy="9" rx="2" ry="2.6"></ellipse><ellipse cx="12" cy="7" rx="2" ry="2.8"></ellipse><ellipse cx="17" cy="9" rx="2" ry="2.6"></ellipse><path d="M12 12.5c3 0 5 1.9 5 4 0 1.7-1.4 2.8-3.2 2.8-1 0-1.3-.4-1.8-.4s-.8.4-1.8.4C8.4 19.3 7 18.2 7 16.5c0-2.1 2-4 5-4Z"></path></svg>';
        var html = '<span class="td-sticky-next-line">' + weatherSvg + '<span class="td-sticky-next-text">' + esc(nextBase) + '</span></span>';
        if (gearNotices.indexOf('overnight') !== -1) {
          html += '<span class="td-sticky-next-line">' + tentSvg + '<span class="td-sticky-next-text">'
            + esc(tdResolveBadgeText('designer.sticky.overnight', 'Overnight trip \u2014 sleep & shelter gear will be added.'))
            + '</span></span>';
        }
        if (gearNotices.indexOf('pet') !== -1) {
          html += '<span class="td-sticky-next-line">' + pawSvg + '<span class="td-sticky-next-text">'
            + esc(tdResolveBadgeText('designer.sticky.pet', 'Pet companion aboard \u2014 their gear will be added too.'))
            + '</span></span>';
        }
        if (cacheHint) {
          html += '<span class="td-sticky-next-line td-sticky-next-line--cache">' + cacheSvg + '<span class="td-sticky-next-text">' + esc(cacheHint) + '</span></span>';
        }
        stickyNext.innerHTML = html;
        stickyNext.hidden = !allDone;
      }
      stickyHint.hidden = !!allDone;
    }
  }
  // Auto-generate trip name when empty (activity, duration, location)
  tdAutoGenerateTripName(canvasEl, state);
  // Designer header title mirrors the official trip name (user request):
  // once a name exists (auto or typed) #td-title shows it; empty/generic
  // placeholders keep the default heading.
  tdRefreshDesignerTitle(canvasEl, state);
};

globalThis.tdInspectorOpen = function tdInspectorOpen() {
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
};

globalThis.tdInspectorClose = function tdInspectorClose() {
  if (typeof window === 'undefined' || !window.globalRightInspector) return;
  window.globalRightInspector.close();
};

globalThis.tdScheduleInspectorRefresh = function tdScheduleInspectorRefresh(canvasEl) {
  if (_tdInspectorTimer) clearTimeout(_tdInspectorTimer);
  globalThis._tdInspectorTimer = setTimeout(function () {
    globalThis._tdInspectorTimer = null;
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
};

/* Which form SECTION a field lives in, and the control the user should land on
 * when taken there — ONE table for every surface that navigates the form: the
 * Trip Summary rows and the deploy bar's missing-field chips both go through
 * tdJumpToField below, so a field can never have two answers about where it is.
 *
 * Both vocabularies are spelled out on purpose: the summary rows name their rows
 * `start`/`duration` (they edit the range control), the required fields are
 * `startDate`/`durationDays`, and a caller must not have to know which surface's
 * spelling it is holding. The optional Details fields beside distance are here
 * for the same reason they were added to the row wiring: missing, the click fell
 * through and did nothing at all (user report).
 */
var TD_FIELD_TARGETS = {
  origin:       { section: '#td-sec-where',   control: '#td-pill-origin' },
  destination:  { section: '#td-sec-where',   control: '#td-pill-dest' },
  distance:     { section: '#td-sec-details', control: '#td-distance-pill' },
  elevation:    { section: '#td-sec-details', control: '#td-elevation-pill' },
  tripName:     { section: '#td-sec-details', control: '#td-trip-name' },
  activity:     { section: '#td-sec-what',    control: '#td-activity-grid' },
  crew:         { section: '#td-sec-who',     control: '#td-crew-members-list' },
  start:        { section: '#td-sec-when',    control: '#td-range-pill' },
  duration:     { section: '#td-sec-when',    control: '#td-range-pill' },
  startDate:    { section: '#td-sec-when',    control: '#td-range-pill' },
  durationDays: { section: '#td-sec-when',    control: '#td-range-pill' }
};

/**
 * Take the user to a field: expand its section, bring it into view, flash the
 * section, then flash AND focus the field's own control so they land on the
 * thing they have to change — not merely near it.
 *
 * Returns true when it navigated, false when the field has no target or its
 * section is not on this canvas (a plugin-hidden section), so a caller can tell
 * "nothing to jump to" from "jumped".
 *
 * A reduced-motion preference keeps the destination and drops the glide
 * (prefers-reduced-motion): the section still arrives at the top of the
 * viewport, it just does not travel there.
 */
globalThis.tdJumpToField = function tdJumpToField(canvasEl, field) {
  if (!canvasEl || !field) return false;
  var target = TD_FIELD_TARGETS[field];
  if (!target) return false;
  var section = canvasEl.querySelector(target.section);
  if (!section) return false;
  section.classList.remove('collapsed');
  var reduced = !!(typeof window !== 'undefined' && window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  try {
    section.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  } catch (_) {
    try { section.scrollIntoView(); } catch (__) {}
  }
  section.classList.add('td-section-flash');
  setTimeout(function () {
    if (section.classList) section.classList.remove('td-section-flash');
  }, 1300);
  // Field-level highlight: flash the control and move focus without a second
  // scroll (the section already scrolled into view).
  var control = canvasEl.querySelector(target.control);
  if (control) {
    control.classList.add('td-field-flash');
    setTimeout(function () {
      if (control.classList) control.classList.remove('td-field-flash');
    }, 1600);
    // Some targets ARE the field (a pill button), others only CONTAIN it: the
    // activity grid is a radiogroup, so focus() on the container is a no-op and
    // the user would arrive at a flashed box with the keyboard still outside it.
    // So focus the control itself when it can take focus, else the option the
    // user picked (their own answer) and failing that the first option.
    var focusTarget = control;
    var inner = null;
    if (typeof control.tabIndex === 'number' && control.tabIndex < 0 &&
        typeof control.querySelector === 'function') {
      inner = control.querySelector('[role="radio"][aria-checked="true"]') ||
        control.querySelector('button:not([disabled]), input:not([disabled]), ' +
          'select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])');
      if (inner) focusTarget = inner;
    }
    if (focusTarget && focusTarget.focus) {
      try { focusTarget.focus({ preventScroll: true }); } catch (_) {
        try { focusTarget.focus(); } catch (__) {}
      }
    }
  }
  return true;
};

globalThis.tdWireSummaryRowClicks = function tdWireSummaryRowClicks(canvasEl) {
  if (!canvasEl) return;
  /** Jump to the section + flash/focus the field for a summary row. */
  var jumpToField = function (row) {
    tdJumpToField(canvasEl, row && row.getAttribute ? row.getAttribute('data-field') : '');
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
};

globalThis.tdEnvPreviewDate = function tdEnvPreviewDate(state) {
  if (!state || !state.startDate) { globalThis._tdEnvPreviewDay = null; return ''; }
  // ONE scope resolver (environment.mjs) answers "which day is on screen": a
  // 0-based trip-day index, or -1 for the whole window. Selecting the trip's
  // FIRST day is a real selection now — the day strip's All chip carries "no
  // narrowing", so a day-1 tap must not clear the selection (that made All and
  // day 1 the same state, which is exactly the distinction the All chip draws).
  if (typeof globalThis.tdEnvPreviewDayIndex === 'function'
      && globalThis.tdEnvPreviewDayIndex(state) >= 0) {
    return globalThis._tdEnvPreviewDay;
  }
  return state.startDate;
};

globalThis.tdRefreshEnvironmentPreview = function tdRefreshEnvironmentPreview(canvasEl, state, cardEl) {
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
  // THE CARD IS A READOUT OF THE TRIP: it never claims there is no start date
  // while the saved trip has one. A state that still names a place but has lost
  // its start window (a repaint from a partially reset scratch state, or a
  // surface that derived its own) used to leave the whole Forecast band on
  // "Waiting for a start date" over a trip that is fully scheduled — and the
  // chips and range painted by the good pass stayed in the DOM, hidden, still
  // carrying that trip's dates. The window is read from the canonical draft
  // (window.tdDraftKey), and ONLY behind `state.origin`: Reset blanks the origin
  // as well, so a deliberately blank form is never repopulated from the last
  // saved trip.
  if (state && state.origin && !state.startDate) {
    try {
      var _winDraftKey = (typeof window !== 'undefined' && window.tdDraftKey)
        ? window.tdDraftKey() : 'td_shell_designer_draft';
      var _winRaw = (typeof window !== 'undefined' && window.localStorage)
        ? window.localStorage.getItem(_winDraftKey) : null;
      var _winDraft = _winRaw ? JSON.parse(_winRaw) : null;
      if (_winDraft && _winDraft.startDate) {
        state = Object.assign({}, state, {
          startDate: _winDraft.startDate,
          durationDays: (typeof state.durationDays === 'number' && state.durationDays > 0)
            ? state.durationDays : _winDraft.durationDays,
          durationSource: state.durationSource || _winDraft.durationSource || '',
          startSource: state.startSource || _winDraft.startSource || '',
        });
      }
    } catch (_) { /* a card with no resolvable window still renders honestly */ }
  }
  // Remember the state THIS card was rendered from: the trip envelope resolves
  // asynchronously and repaints the score card (tdEnvRenderEnvelope), which
  // needs this card's own source — the designer's live state or the Briefing
  // clone's derived-from-draft state. Never tdGetState() there: a Briefing
  // card beside a live designer would then grade the designer's scratch trip.
  try { card.__tdEnvState = state; } catch (_) { /* frozen card — repaint skips */ }

  var fmt = function (mins) {
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  };

  // HTML-escape user-controlled values (waypoint/destination names cross
  // into innerHTML for the waypoint strip — a draft place name can carry
  // arbitrary text).
  var esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  // Element lookup across the Conditions card AND its standalone sun-path
  // sibling (user request: the sun card moved OUT of the Conditions card
  // into its own inspector card, so sun bindings no longer live under
  // #td-canvas-env). Searches the card, then the card's parent (the
  // sibling container — covers both the designer inspector and the
  // Briefing's ConditionsPreview slot), then the document as a last
  // resort. Sun bindings (env-sunrise/env-sunset/env-daylight*) only
  // exist in the sun card, so widening the scope never collides.
  var q = function (sel) {
    var el = card.querySelector(sel);
    if (!el && card.parentNode && typeof card.parentNode.querySelector === 'function') {
      el = card.parentNode.querySelector(sel);
    }
    if (!el && typeof document !== 'undefined' && document.querySelector) {
      el = document.querySelector(sel);
    }
    return el;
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
  // Swapping to a nearby trip place can reuse another place's cached forecast
  // (<50 km). Ensure any shareable cache is aliased to the selected place and
  // adopt its device copy into the display payload so this preview shows cached
  // conditions instead of "No forecast for this location yet".
  if (state && state.origin && state.startDate
      && (tdWeatherLive() || (wxDemoForEmpty && typeof wxDemoForEmpty.temp === 'number'))
      && !tdEnvPayloadCoversSelected(state, wxForEmpty)
      && !tdEnvPayloadCoversSelected(state, wxDemoForEmpty)) {
    try {
      var selEnvKey = (typeof tdEnvSelectedLocKey === 'function') ? tdEnvSelectedLocKey(state) : 'origin';
      if (typeof tdEnvLocForecastMissing === 'function') tdEnvLocForecastMissing(state, selEnvKey);
      if (typeof tdPrefillForecastForLocation === 'function') {
        var cachedForSel = tdPrefillForecastForLocation(state);
        if (cachedForSel && typeof cachedForSel === 'object' && typeof cachedForSel.temp === 'number'
            && tdEnvPayloadCoversSelected(state, cachedForSel)) {
          wxForEmpty = cachedForSel;
          if (typeof window !== 'undefined') {
            window.__tdLastWeatherData = cachedForSel;
            if (!cachedForSel._fetchedAt) cachedForSel._fetchedAt = Date.now();
            if (typeof _tdForecastLocKey === 'function') window.__tdForecastOrigin = _tdForecastLocKey(state);
            if (typeof window.__tdForecastFetchTime !== 'number') window.__tdForecastFetchTime = Date.now();
          }
          hasRealForEmpty = !!(!cachedForSel.isDemo && !cachedForSel.demo);
          weatherLiveForEmpty = tdWeatherLive() || (hasRealForEmpty && tdEnvHasForecastFor(state, cachedForSel));
          if (hasRealForEmpty || weatherLiveForEmpty) wxDemoForEmpty = null;
        }
      }
    } catch (_) { /* best-effort cached adoption */ }
  }
  var emptyTitleEl = card.querySelector('[data-bind="env-empty-title"]');
  var emptyDescEl = card.querySelector('[data-bind="env-empty-desc"]');
  // ONE owner for the strip's Refresh control. It used to be written only by the
  // no-forecast branch, so a button made visible there survived into every other
  // state — the paste that reported this bug had a live "Refresh" sitting under
  // "Waiting for a start date", a control that could not act beside copy that
  // never asked it to.
  var emptyRefreshBtn = card.querySelector('#td-env-empty-refresh');
  var emptyCanRefresh = (typeof tdForecastRefreshAvailable === 'function')
    && tdForecastRefreshAvailable(state);
  if (envEmpty) {
    // No payload for the place being previewed — the one condition both the
    // loading state and the "hit Refresh" guidance answer to.
    var noCoverageYet = (tdWeatherLive()
        || (wxDemoForEmpty && typeof wxDemoForEmpty.temp === 'number'))
      && !tdEnvPayloadCoversSelected(state, wxForEmpty)
      && !tdEnvPayloadCoversSelected(state, wxDemoForEmpty);
    // Swapping forecast locations fetches the newly selected place, so while
    // that fetch travels the strip states what is happening instead of asking
    // for a Refresh the user should not have to make (user report: "there is a
    // brief moment where it says 'Hit Refresh to fetch conditions for Waypoint
    // 2' … we just need to show a loading indicator"). Derived from the fetch's
    // own in-flight marker, so it can never be a state of its own that someone
    // has to remember to clear — and a place whose forecast is already on the
    // device never reaches this branch at all (the fetch paints it first, which
    // is what keeps a swap flicker-free).
    var forecastLoading = noCoverageYet
      && (typeof tdForecastIsLoading === 'function') && tdForecastIsLoading();
    // A manual Refresh that did NOT land, read from the fetch's own bookkeeping
    // (`__tdForecastError`, written by every failing settle path). It outranks
    // the guidance — "hit Refresh" beside a click that just failed would say
    // nothing happened — and it shows even when a payload for this place is
    // already on screen, because then the honest report is that the REFRESH
    // failed while the last known forecast still renders. Scoped to the SELECTED
    // location: changing the place moves on from the failure the user did not
    // ask this place to have.
    var fcError = (typeof window !== 'undefined') ? window.__tdForecastError : null;
    var forecastError = false;
    if (fcError && typeof fcError === 'object') {
      var errSelKey = (typeof tdEnvSelectedLocKey === 'function') ? tdEnvSelectedLocKey(state) : '';
      // …and only while the ↻ it points at can be offered: its copy ends in
      // "tap Refresh to try again", so reporting a failure on a deck where that
      // control is hidden (no RPC bridge — the one failing path the predicate
      // rejects) would send the user to something that is not there.
      var canRetry = (typeof tdForecastRefreshAvailable === 'function')
        && tdForecastRefreshAvailable(state);
      forecastError = canRetry
        && (!fcError.selKey || !errSelKey || String(fcError.selKey) === String(errSelKey));
    }
    if (envEmpty.classList) {
      if (forecastLoading) envEmpty.classList.add('td-env-empty--loading');
      else envEmpty.classList.remove('td-env-empty--loading');
      // Same discipline for the error variant: applied on EVERY repaint, both
      // ways, so a failed attempt's tint can never outlive the report.
      if (forecastError) envEmpty.classList.add('td-env-empty--error');
      else envEmpty.classList.remove('td-env-empty--error');
    }
    if (!hasStart) {
      envEmpty.hidden = false;
      // No window means nothing a fetch could describe.
      if (emptyRefreshBtn) emptyRefreshBtn.hidden = true;
      if (emptyTitleEl) emptyTitleEl.textContent = tdI18nText('designer.env.empty.title', 'Waiting for a start date');
      if (emptyDescEl) emptyDescEl.textContent = tdI18nText('designer.env.empty.desc',
        'Set your start date to preview sunrise, sunset & daylight — temps & wind follow once your location\u2019s weather loads.');
    } else if (forecastLoading) {
      envEmpty.hidden = false;
      // A fetch is already travelling; offering a second one would be a
      // control that can only duplicate the work in flight.
      if (emptyRefreshBtn) emptyRefreshBtn.hidden = true;
      // The place is not named here either (same rule as the guidance): the
      // chip beside this line states it, and the loading sentence only has to
      // say what is happening.
      if (emptyTitleEl) emptyTitleEl.textContent = tdI18nText('designer.env.empty.loading.title', 'Fetching conditions…');
      if (emptyDescEl) {
        emptyDescEl.textContent = tdI18nText('designer.env.empty.loading.descNoLoc', 'Getting the forecast…');
      }
    } else if (forecastError) {
      // The click was made and the fetch did not land. Same strip (it IS the
      // card's status surface), different sentence, and no place in it: the
      // selected place is stated by the chip one line above (user request: no
      // duplicated text), and the retry is the ↻ in that same line.
      envEmpty.hidden = false;
      // This copy ends in "tap Refresh to try again", so the control it names
      // is offered exactly when the same predicate says it can act.
      if (emptyRefreshBtn) emptyRefreshBtn.hidden = !emptyCanRefresh;
      if (emptyTitleEl) emptyTitleEl.textContent = tdI18nText('designer.env.empty.error.title', 'Refresh failed');
      if (emptyDescEl) {
        emptyDescEl.textContent = tdI18nText('designer.env.empty.error.desc',
          'Check your connection, then tap Refresh to try again.');
      }
    } else if (noCoverageYet) {
      // No forecast for the selected location AND no fetch in flight for it —
      // a real payload for another place, or no demo payload covering it
      // either. Shown in live AND demo mode — the demo notice is gone, so this
      // strip owns the 'pick a location and hit Refresh' messaging. When
      // neither a live key nor a demo seam exists, the seasonal sample renders
      // below instead, so the strip stays hidden (pre-existing behavior).
      envEmpty.hidden = false;
      if (emptyTitleEl) emptyTitleEl.textContent = tdI18nText('designer.env.empty.noForecast.title', 'No forecast for this location yet');
      if (emptyDescEl) {
        // The place is NOT named here (user request: consolidate + remove
        // duplicated text): whatever names it — the pressed chip one line above,
        // or the status line when there is no chip — sits right next to this
        // sentence, and "for Malagón" under a pressed "🏔️ Destination — Malagón"
        // said it twice. The copy keeps only what the user must DO (or, with no
        // place picked at all, that a place is still missing).
        var noFcLoc = tdEnvSelectedLocLabel(state) || state.origin || '';
        // The same discipline the ERROR branch above already applies, for the
        // same reason: this sentence used to end in "hit Refresh", but the
        // body's ↻ was removed from the location row (the header Stale chip owns
        // the refresh path now), and the Stale chip renders only when the payload
        // is genuinely stale. So on a deck with no live source / no API key / an
        // unresolvable place the card told the user to press a control that
        // cannot be there (user report: "there is not refresh button"). Gate the
        // instruction on the SAME predicate, and state the state instead when no
        // refresh can be offered.
        var noFcCanRetry = (typeof tdForecastRefreshAvailable === 'function')
          && tdForecastRefreshAvailable(state);
        /* The copy and the CONTROL are decided by the SAME predicate, in the same
           pass. They used to disagree: the strip promised a Refresh that only the
           header Stale chip could deliver, and that chip renders when a payload is
           stale or the trip has gaps — which a card with NO payload has neither
           of. So the sentence named a control that was not on screen (user
           report: "there is not refresh button"). The button lives in the strip,
           and is shown exactly when the sentence says to press it. */
        if (emptyRefreshBtn) emptyRefreshBtn.hidden = !(noFcCanRetry && emptyCanRefresh);
        if (noFcLoc) {
          emptyDescEl.textContent = noFcCanRetry
            ? tdI18nText('designer.env.empty.noForecast.desc',
              'Hit Refresh to fetch conditions.')
            : tdI18nText('designer.env.empty.noForecast.descUnavailable',
              'Conditions are not available for this location yet.');
        } else {
          emptyDescEl.textContent = tdI18nText('designer.env.empty.noForecast.descNoLoc',
            'Pick a location to load its conditions.');
        }
      }
    } else {
      envEmpty.hidden = true;
    }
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
    var el = q('[data-bind="' + bind + '"]');
    if (el) el.textContent = val;
  };

  var daylightSubEl = q('[data-bind="env-daylight-sub"]');
  var sunCard = q('#td-env-sun-card');
  var lunarCard = q('#td-env-lunar-card');
  if (sunCard) sunCard.style.display = tdIsPluginEnabled('sky') ? '' : 'none';
  var lunar = null;
  if (lunarCard && tdIsPluginEnabled('lunar') && state && state.startDate && typeof tdComputeMoonPhase === 'function') {
    try { lunar = tdComputeMoonPhase(new Date(prevDate || state.startDate)); } catch (_) { lunar = null; }
  }
  var setLunarText = function (bind, val) {
    var el = q('[data-bind="' + bind + '"]');
    if (el) el.textContent = val == null ? '—' : String(val);
  };
  var setLunarHtml = function (bind, html) {
    var el = q('[data-bind="' + bind + '"]');
    if (el) el.innerHTML = html == null ? '' : String(html);
  };
  if (lunarCard) {
    var lunarOn = tdIsPluginEnabled('lunar');
    lunarCard.style.display = lunarOn ? '' : 'none';
    setLunarText('env-lunar-label', tdResolveBadgeText('designer.env.lunar.title', 'Lunar phase'));
    if (lunar) {
      var lunarGlyphs = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
      var lunarPhaseName = String(lunar.phaseName || '');
      var lunarPhaseKey = 'lunar.phase.' + lunarPhaseName.toLowerCase().replace(/\s+/g, '-');
      var lunarPhaseLabel = tdResolveBadgeText(lunarPhaseKey, lunarPhaseName || tdResolveBadgeText('designer.env.lunar.title', 'Lunar phase'));
      setLunarText('env-lunar-icon', lunarGlyphs[Math.min(7, Math.round((lunar.fraction || 0) * 8) % 8)]);
      setLunarText('env-lunar-phase', lunarPhaseLabel);
      setLunarText('env-lunar-illum', lunar.illumination + '%');
      setLunarText('env-lunar-phase-lg', lunarPhaseLabel);
      setLunarText('env-lunar-illum-lg', lunar.illumination + '% ' + tdResolveBadgeText('designer.env.lunar.illuminated', 'illuminated'));
      // User request: the card shows a moon with the RIGHT phase — an SVG
      // disc whose terminator matches the actual illumination/waxing state.
      if (typeof tdMoonDiscSvg === 'function') {
        var disc = tdMoonDiscSvg(lunar);
        if (disc) setLunarHtml('env-lunar-disc', disc);
      }
      setLunarText('env-lunar-copy', lunar.illumination <= 20
        ? tdResolveBadgeText('designer.env.lunar.dark', 'Dark skies — excellent for stargazing.')
        : (lunar.illumination >= 70
          ? tdResolveBadgeText('designer.env.lunar.bright', 'Bright moonlight — carry a headlamp.')
          : tdResolveBadgeText('designer.env.lunar.moderate', 'Moderate moonlight — good night visibility.')));
    } else {
      setLunarText('env-lunar-phase', '—');
      setLunarText('env-lunar-illum', '—');
      setLunarText('env-lunar-phase-lg', '—');
      setLunarText('env-lunar-illum-lg', '—');
      setLunarText('env-lunar-copy', tdResolveBadgeText('designer.env.lunar.empty', 'Set a start date to see the lunar phase.'));
    }
  }
  var sunMarker = q('#td-env-sun-marker');
  var daylightIcon = q('[data-bind="env-daylight-icon"]');
  var setNightStart = function (night) {
    if (sunCard) sunCard.classList.toggle('td-env-night', !!night);
    if (daylightIcon) daylightIcon.textContent = night ? '🌙' : '☀️';
    // The arc marker follows the mode too. In night mode the marker becomes
    // the ILLUMINATION moon: a moon-phase glyph so the user can see how lit
    // the moon will be along its trajectory (the starfield + lunar arc layers
    // render via .td-env-night), with the phase + illumination readable on
    // hover when moon data is computable for the preview day; falls back to
    // the generic 🌙 otherwise. Purple glow is applied by the .td-env-night rule.
    if (sunMarker) {
      if (night) {
        var moon = null;
        if (prevDate) {
          try { moon = tdComputeMoonPhase(new Date(prevDate)); } catch (_) { moon = null; }
        }
        sunMarker.textContent = moon ? tdMoonPhaseGlyph(moon) : '🌙';
        // The phase NAME is data from the provider, not copy: it goes through
        // the same lunar.phase.* keys the card below uses, so a Spanish
        // tooltip cannot say "Waning Gibbous" over a card saying
        // "Gibosa menguante" (user report 2026-11-29).
        sunMarker.title = moon
          ? (tdResolveBadgeText('lunar.phase.' + String(moon.phaseName || '').toLowerCase().replace(/\s+/g, '-'), moon.phaseName)
            + ' · ' + moon.illumination + '%')
          : '';
      } else {
        sunMarker.textContent = '☀️';
        sunMarker.title = '';
      }
    }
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
    var daylightText = nightStart
      ? tdFormatDarknessRemaining(sun, prevDate)
      : tdFormatRemainingDaylight(sun, prevDate);
    setText('env-daylight', daylightText);
    // Condensed state: the collapsed header keeps the ONE fact the card
    // exists to answer. Same string, same render pass — the header value and
    // the body value cannot drift apart.
    setText('env-daylight-head', daylightText);
    setSunMarker();
    // Night start (at or after sunset — 0 daylight remaining): amber-
    // highlight the row + swap to a moon icon so the dark start stands out.
    setNightStart(nightStart);
    // Label follows the mode: "Daylight left" by day, "Darkness left" on
    // the moon card (same element — runtime i18n swap via the dict).
    var daylightLabelEl = q('[data-bind="env-daylight-label"]');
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
    setText('env-daylight-head', '\u2014');
    if (daylightSubEl) daylightSubEl.hidden = true;
    setNightStart(false);
    setSunMarker();
  }
  // Sun-card collapse toggle (canonical .td-insp-head pattern, user
  // request: "td-env-sun-card needs a header and a collapsable/expandable
  // toggle"). Collapsed hides the arc + times body; the remaining time is
  // mirrored into the header (env-daylight-head) so the condensed card still
  // answers its own title. Wired once per element (same _wired guard as the
  // env-card toggle).
  var sunToggleEl = q('#td-env-sun-toggle');
  if (sunToggleEl && !sunToggleEl._wired) {
    sunToggleEl._wired = true;
    sunToggleEl.addEventListener('click', function () {
      tdToggleSunCard(sunCard);
    });
    sunToggleEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tdToggleSunCard(sunCard);
      }
    });
  }
  var lunarToggleEl = q('#td-env-lunar-toggle');
  if (lunarToggleEl && !lunarToggleEl._wired) {
    lunarToggleEl._wired = true;
    lunarToggleEl.addEventListener('click', function () { tdToggleLunarCard(lunarCard); });
    lunarToggleEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        tdToggleLunarCard(lunarCard);
      }
    });
  }
  // Open lunar forecast button (user request 2026-09): opens the FULL
  // lunar phase view — the LunarPhaseFull widget (phase, illumination,
  // rise/set, visibility, night-hike advisories) — in a FULL MODAL view.
  // The modal owns its own focus trap + Escape; when the modal/widget
  // path is unavailable (no DOM body / no widget registry), the click
  // falls back to the rail lunar panel so the action never dead-ends.
  var lunarOpenEl = q('#td-env-lunar-open');
  if (lunarOpenEl && !lunarOpenEl._wired) {
    lunarOpenEl._wired = true;
    lunarOpenEl.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      if (!tdOpenLunarFullModal() && typeof window !== 'undefined' &&
          typeof window.globalShowPanel === 'function') {
        window.globalShowPanel('lunar');
      }
    });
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
      effective: num(cur.effectiveC),
      effectiveMeta: (cur && cur.effectiveMeta && typeof cur.effectiveMeta === 'object') ? cur.effectiveMeta : null,
      wind: num(cur.wind != null ? cur.wind : (cur.wind && cur.wind.speed)),
      windDeg: num(cur.windDeg != null ? cur.windDeg : (cur.wind && cur.wind.deg)),
      // Gusts ride the same slot as the wind (the WeatherSlot contract's
      // `gust`, km/h). null when the provider states none — never 0.
      gust: num(cur.gust),
      humidity: num(cur.humidity != null ? cur.humidity : main.humidity),
      // Rain = precipitation probability % (canonical WeatherSlot contract).
      // Prefer main.pop (0-1 → %) when present; a numeric cur.rain is
      // already a probability on demo/seasonal payloads. An OWM-style
      // current.rain OBJECT (mm buckets) has no place here — num() rejects it.
      rain: num(main.pop != null ? main.pop * 100 : (typeof cur.rain === 'number' ? cur.rain : null)),
      // Precipitation AMOUNT (mm per 3h block), the second half of the rain
      // reading: the conditions tile states it beside the probability because
      // "80%" and "8 mm" answer different questions. Null when the provider
      // does not measure it — never 0, which would read as a dry hour.
      precipMm: num(cur.precipMm),
      snowMm: num(cur.snowMm),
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
    var el = q('[data-bind="' + bind + '"]');
    if (el) {
      el.setAttribute('data-grad', grad || '');
      if (color) el.style.setProperty('--gx', color);
    }
  };
  // Delegate to the canonical WeatherGrades module for color grading.
  var _WG = (typeof window !== 'undefined' && window.WeatherGrades) || {};
  var windColor = _WG.windColor || function (w) {
    if (w < 12) return '#6ee7b7';
    if (w < 25) return '#fcd34d';
    if (w < 40) return '#fb923c';
    return '#f87171';
  };
  // Rain color grading reads PROBABILITY % (the canonical WeatherSlot
  // contract) — not mm. Low chance reads cool/blue, high chance deep blue.
  var rainColor = _WG.rainColor || function (r) {
    if (r <= 10) return '#93c5fd';
    if (r < 30) return '#60a5fa';
    if (r < 60) return '#38bdf8';
    return '#2563eb';
  };
  // Universal temperature color grading — delegates to GearKit.tempColorForDisplay
  // (15–30 °C white; above 30 °C yellow→orange→red→deep-red; below 15 °C cool-side).
  var tempColor = _WG.tempColor || function (t) {
    if (t == null) return null;
    return (window.GearKit && window.GearKit.tempColorForDisplay)
      ? window.GearKit.tempColorForDisplay(t)
      : '#ffffff';
  };
  var na = tdI18nText('designer.env.rain.na', 'n/a');
  // Compact compass label for the wind tile (user report: the "· 100°"
  // suffix was ellipsized away in the narrow 3-column tile layout — the
  // direction is important info and must survive). A 16-point compass
  // letter (100° → 'E') is ~40% shorter than "· 100°" and reads better;
  // the exact degrees stay available on hover via the tile title.
  var WIND_DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  var tdWindDirName = function (deg) {
    if (deg == null || !isFinite(Number(deg))) return '';
    var index = Math.round((((Number(deg) % 360) + 360) % 360) / 22.5) % 16;
    return WIND_DIRS[index];
  };
  // Multi-day window aggregate — computed BEFORE the tiles so every tile
  // can switch to a range for 2+ day trips (user request: "if multi day
  // every value should be a range"). The raw payload is passed only when it
  // covers the SELECTED forecast location (real, or the demo payload
  // resolved for it) — a cached payload for another place must never feed
  // the window summary.
  // SCOPE (user request): the day strip's explicit selection narrows the card
  // to ONE day (its own high/low, wind, rain, humidity + its own condition);
  // with none — the All chip — it is the whole trip window. Both aggregates
  // return the SAME shape, so every reader below switches scope without
  // switching code (`scopeAgg.days` is the scope's own day count).
  // ONE resolver for the scope (NOW / one day / the trip window / a window
  // inside one calendar day) — the Details condition strip reads the SAME
  // scope from this function, so its Min/Max pills cannot quote a different
  // moment than this banner (user report 2026-10-18).
  var _scope = (typeof globalThis.tdEnvScopeAggregate === 'function')
    ? globalThis.tdEnvScopeAggregate(state, (hasReal && hasForLoc) ? wx : wxDemo, wxAll)
    : null;
  var _aggRaw = _scope ? _scope.wxRaw : ((hasReal && hasForLoc) ? wx : wxDemo);
  var _scopeDayIdx = _scope ? _scope.dayIdx
    : ((typeof tdEnvPreviewDayIndex === 'function') ? tdEnvPreviewDayIndex(state) : -1);
  // NOW scope: no aggregate at all. The banner states the live current reading
  // and the tiles their single values — a current observation has no min/max,
  // so a window or day range here would be a fact about other moments wearing
  // this one's label.
  var _isNowScope = _scope ? _scope.isNow
    : ((typeof globalThis.tdEnvPreviewIsNow === 'function') ? globalThis.tdEnvPreviewIsNow(state) : false);
  var scopeAgg = _scope ? _scope.scopeAgg : null;
  // ONE-CALENDAR-DAY trip window scoping: the TRIP scope states the WINDOW's own
  // coldest→warmest from the hours INSIDE it, rather than whole-day peaks or
  // out-of-window extremes.
  //
  // The gate is the trip's SHAPE — does its own window cross midnight? — not its
  // stored duration. Keying it on durationDays < 1 excluded a DAY trip
  // (durationDays 1, ending sunset-ish the SAME day), whose TRIP scope then fell
  // through to the live current reading while a 2h trip got a range (user report:
  // "clicking TRIP on a non-overnight trip shows the now"). Measured in the
  // served app: a 09:00 → 18:47 day trip printed 21°C — the live reading — with
  // its own window's hours (12/15/19°C) sitting in the payload.
  //
  // The window comes from the SAME end resolver the rest of the app uses
  // (tdTripEndDate: sunset-aware for a 1-day plan, the overnight end for an
  // overnight one), NOT start + durationDays — for durationDays 1 that formula
  // runs a full 24h into the next morning and would summarise the night.
  // The window-inside-one-calendar-day aggregate, resolved by the SAME scope
  // helper as the day/window aggregates above (tdEnvScopeAggregate).
  var subDayAgg = _scope ? _scope.subDayAgg : null;


  if (wxAll && wxAll.temp !== null) {
    var condTxt = wxAll.condition;
    // The condition is ALWAYS written, empty included. Guarding the write on
    // `if (condTxt)` meant a render whose payload carried no current condition
    // left the PREVIOUS scope's caption in the DOM — so switching from the All
    // scope (whose caption block writes "Variable conditions across the
    // window") to the NOW scope left that window caption sitting over a
    // current reading, in the one place whose job is to say which reading is
    // on screen. The ICON keeps its guard: no condition, no icon to derive.
    setText('env-cond', condTxt || '');
    if (condTxt) setText('env-cond-ico', tdEnvCondIcon(condTxt));
    // Temperature (user requests): the TRIP scope states the trip WINDOW's
    // coldest low → warmest high in the banner temp, at EVERY trip length.
    // A multi-day window takes it from the window aggregate (each day's
    // actualLow/High, matched to the trip's own dates); EVERY window that fits
    // inside one calendar day — a 2h quick loop AND a full day trip — takes it
    // from that window's own in-window hourly slots. Both halves were missing
    // at some point: first the whole sub-day path (a 2h trip clicked on TRIP
    // showed ONE temperature while a 3-day trip showed a range), then the
    // day-trip half of it (a 09:00 → 18:47 day trip showed the live current
    // reading, which is why changing the start day changed nothing).
    //
    // The NOW scope keeps the live current reading — a current observation
    // has no min/max — and a window whose payload carries no hourly slots
    // falls back to the single reading rather than inventing a spread. A
    // window that does not actually vary (rounded low === high) states the
    // one value too: "18–18°C" is noise, not information.
    // Color-graded by the warmest value.
    var subDayTemps = (_isNowScope || !subDayAgg) ? null : subDayAgg;
    var subDayLo = (subDayTemps && typeof subDayTemps.tempMin === 'number') ? Math.round(subDayTemps.tempMin) : null;
    var subDayHi = (subDayTemps && typeof subDayTemps.tempMax === 'number') ? Math.round(subDayTemps.tempMax) : null;
    // One formatter for every temperature range: a tight en dash between two
    // MINUS signs read as a doubled dash ("-3–-1°C", user report), so negative
    // bounds are stated with words. The unit is appended below.
    var subDayRange = (subDayLo != null && subDayHi != null && subDayLo !== subDayHi)
      ? _tdTempRange(subDayLo, subDayHi, '')
      : null;
    // The scope aggregate's own range, with the SAME "a range that does not
    // vary says so once" rule the sub-day branch below applies: a short window
    // that crosses midnight is scoped by its own hours, and those can be flat
    // ("16–16°C" is noise, not information).
    var _scopeLo = (scopeAgg && scopeAgg.lo != null) ? Math.round(scopeAgg.lo) : null;
    var _scopeHi = (scopeAgg && scopeAgg.hi != null) ? Math.round(scopeAgg.hi) : null;
    var dispTemp = (_scopeLo != null && _scopeHi != null)
      ? _tdTempRange(_scopeLo, _scopeHi)
      : (subDayRange
        ? subDayRange + '°C'
        : (subDayAgg && subDayAgg.temp != null
          ? Math.round(subDayAgg.temp) + '°C'
          : Math.round(wxAll.temp) + '°C'));
    setText('env-temp-now', dispTemp);
    setGrad('env-temp-now', 'temp', tempColor((scopeAgg && scopeAgg.hi != null)
      ? scopeAgg.hi
      : (subDayAgg && subDayAgg.tempMax != null ? subDayAgg.tempMax : wxAll.temp)));
    // (the hover-revealed "Lo … \u00B7 Hi …" pair that used to sit here is
    // RETIRED \u2014 user request: the banner already states the window range in
    // its own temp line, so the pair only repeated it. The wind/rain metrics
    // below are the whole of the hover reveal now.)
    var dispFeel = (subDayAgg && subDayAgg.feel != null)
      ? subDayAgg.feel
      : wxAll.feel;
    // Real Feel follows the SAME scope as the air reading above: the window's
    // own hours, then the selected day/trip aggregate, then the current slot.
    // Falling back to `wxAll.effective` under a scoped range quoted the NOW
    // observation while the range described other hours (user report: the
    // banner said 1° while the Trip rules and hazards said 3° / 4°).
    var dispEffective = null;
    var dispEffectiveMeta = null;
    if (subDayAgg && subDayAgg.effective != null) {
      dispEffective = subDayAgg.effective;
      dispEffectiveMeta = (subDayAgg.effectiveMeta && typeof subDayAgg.effectiveMeta === 'object') ? subDayAgg.effectiveMeta : null;
    } else if (scopeAgg && scopeAgg.effective != null) {
      dispEffective = scopeAgg.effective;
      dispEffectiveMeta = (scopeAgg.effectiveMeta && typeof scopeAgg.effectiveMeta === 'object') ? scopeAgg.effectiveMeta : null;
    } else if (wxAll.effective != null) {
      dispEffective = wxAll.effective;
      dispEffectiveMeta = wxAll.effectiveMeta || null;
    }
    var feelNum = (typeof dispFeel === 'number') ? Math.round(dispFeel) : null;
    var effectiveNum = (typeof dispEffective === 'number') ? Math.round(dispEffective) : null;
    var statedTemp = (subDayAgg && subDayAgg.temp != null)
      ? Math.round(subDayAgg.temp)
      : (typeof wxAll.temp === 'number' ? Math.round(wxAll.temp) : null);
    var _feelMode = 'tripdialer';
    try {
      if (typeof window !== 'undefined' && typeof window.getWeatherFeelMode === 'function' && window.getWeatherFeelMode() === 'openweather') _feelMode = 'openweather';
    } catch (_) {}
    if (effectiveNum == null && _feelMode === 'tripdialer' && typeof window !== 'undefined' && window.EffectiveTemperature) {
      try {
        var _et = window.EffectiveTemperature;
        var _etSlot = {
          temp: (subDayAgg && subDayAgg.temp != null) ? subDayAgg.temp : wxAll.temp,
          feel: dispFeel,
          wind: (subDayAgg && subDayAgg.wind != null) ? subDayAgg.wind : wxAll.wind,
          humidity: (subDayAgg && subDayAgg.humidity != null) ? subDayAgg.humidity : wxAll.humidity,
          gust: (subDayAgg && subDayAgg.gust != null) ? subDayAgg.gust : wxAll.gust,
          clouds: (subDayAgg && subDayAgg.clouds != null) ? subDayAgg.clouds : wxAll.clouds,
          uvi: (subDayAgg && subDayAgg.uvi != null) ? subDayAgg.uvi : wxAll.uvi
        };
        var _etRes = null;
        if (_et && typeof _et.forSlot === 'function') {
          _etRes = _et.forSlot(_etSlot, null, {});
        } else if (_et && typeof _et.compute === 'function') {
          _etRes = _et.compute({
            tempC: _etSlot.temp,
            feelsLikeC: _etSlot.feel,
            windKmh: _etSlot.wind,
            humidityPct: _etSlot.humidity
          }, {});
        }
        if (_etRes && _etRes.ok && typeof _etRes.effectiveC === 'number' && isFinite(_etRes.effectiveC)) {
          effectiveNum = Math.round(_etRes.effectiveC);
          if (!dispEffectiveMeta) {
            dispEffectiveMeta = _etRes.effectiveMeta || { available: _etRes.available, deltas: _etRes.deltas, band: _etRes.band, groundSource: _etRes.groundSource, solarSource: _etRes.solarSource, acclimationSamples: _etRes.acclimationSamples };
          }
        }
      } catch (_) {}
    }
    var showRealFeel = (_feelMode === 'tripdialer' && effectiveNum !== null);
    var showProviderFeel = !showRealFeel && feelNum !== null && (statedTemp === null || feelNum !== statedTemp);
    var _feelEl = q('[data-bind="env-feel"]');
    var _escHtml = function (s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    };
    var _showEnvFeelExplanation = function (el) {
      var data = el && el.__tdEnvFeelExplain ? el.__tdEnvFeelExplain : null;
      if (!data) return;
      var title = tdI18nText('widget.forecast.activeExplainDialogTitle', 'Why “Trip Dialed Real Feel”?');
      var intro = tdI18nText('widget.forecast.activeExplainIntroSimple',
        'Trip Dialed Real Feel adjusts for conditions and movement, so it can differ from air temperature and feels-like.');
      function _fmtTemp(v) { return (typeof v === 'number' && isFinite(v)) ? (Math.round(v) + '°') : '—'; }
      function _fmtDelta(v) {
        if (typeof v !== 'number' || !isFinite(v) || Math.abs(v) < 0.05) return '';
        var n = Math.round(v * 10) / 10;
        var s = (Math.abs(n - Math.round(n)) < 0.001 ? String(Math.round(n)) : n.toFixed(1));
        return (n > 0 ? '+' : '') + s + '°';
      }
      function _svg(kind) {
        var common = 'class="fcx-svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';
        if (kind === 'air') return '<svg ' + common + '><path d="M14 14.8V5.5a2 2 0 1 0-4 0v9.3a4 4 0 1 0 4 0Z"></path><path d="M10 9h4"></path></svg>';
        if (kind === 'feels') return '<svg ' + common + '><path d="M12 3v14"></path><path d="M8.5 13.5a3.5 3.5 0 1 0 7 0c0-1.4-.8-2.4-2-3.1V6a1.5 1.5 0 1 0-3 0v4.4c-1.2.7-2 1.7-2 3.1Z"></path><path d="M5 8c1.2-1.2 2.8-1.2 4 0"></path><path d="M15 8c1.2-1.2 2.8-1.2 4 0"></path></svg>';
        if (kind === 'active') return '<svg ' + common + '><path d="M13 2 4 14h6l-1 8 9-12h-6z"></path></svg>';
        if (kind === 'wind') return '<svg ' + common + '><path d="M3 8h10a3 3 0 1 0-3-3"></path><path d="M4 12h13a3 3 0 1 1-3 3"></path><path d="M2 16h7"></path></svg>';
        if (kind === 'sun') return '<svg ' + common + '><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2.5"></path><path d="M12 19.5V22"></path><path d="M4.9 4.9l1.8 1.8"></path><path d="M17.3 17.3l1.8 1.8"></path><path d="M2 12h2.5"></path><path d="M19.5 12H22"></path><path d="M4.9 19.1l1.8-1.8"></path><path d="M17.3 6.7l1.8-1.8"></path></svg>';
        if (kind === 'ground') return '<svg ' + common + '><path d="M3 18h18"></path><path d="M6 18l2.5-5 2.5 3 2-4 5 6"></path></svg>';
        if (kind === 'trend') return '<svg ' + common + '><path d="M4 18h16"></path><path d="M6 15l4-4 3 3 5-6"></path><path d="M14 8h4v4"></path></svg>';
        if (kind === 'humidity') return '<svg ' + common + '><path d="M12 3s5 5.2 5 9a5 5 0 0 1-10 0c0-3.8 5-9 5-9Z"></path></svg>';
        if (kind === 'terrain') return '<svg ' + common + '><path d="M3 18 9 8l4 5 2-2 6 7"></path><path d="M3 18h18"></path></svg>';
        if (kind === 'wet') return '<svg ' + common + '><path d="M7 17a4 4 0 0 1 0-8 5 5 0 0 1 9.7 1.5A3.5 3.5 0 0 1 16 17Z"></path><path d="M8 20l1-2"></path><path d="M12 21l1-2"></path><path d="M16 20l1-2"></path></svg>';
        return '<svg ' + common + '><circle cx="12" cy="12" r="8"></circle></svg>';
      }
      var providerName = tdI18nText('panel.weather.source.live', 'OpenWeatherMap');
      try {
        var src = (typeof window !== 'undefined' && typeof window.getWeatherSource === 'function') ? window.getWeatherSource() : 'live';
        if (src === 'weathernext') providerName = tdI18nText('panel.weather.source.weathernext', 'WeatherNext (Google)');
      } catch (_) {}
      var airTxt = _fmtTemp(data.airC);
      var feelsTxt = _fmtTemp(data.feelsC);
      var activeTxt = _fmtTemp(data.activeC);
      var airLabel = providerName + ' — ' + tdI18nText('widget.forecast.activeExplainAirTemp', 'Air temperature');
      var feelsLabel = providerName + ' — ' + tdI18nText('widget.forecast.activeExplainProviderFeels', 'Feels like');
      var realFeelLabel = tdI18nText('widget.forecast.activeExplainRealFeel', 'Trip Dialed Real Feel');
      var rows = [
        { ico: _svg('air'), label: airLabel, sub: tdI18nText('widget.forecast.activeExplainAirSub', 'Normal temperature'), value: airTxt },
        { ico: _svg('feels'), label: feelsLabel, value: feelsTxt },
        { ico: _svg('active'), label: realFeelLabel, value: activeTxt, accent: true }
      ];
      var detailsHtml = '<div style="display:grid;gap:8px;">';
      for (var ri = 0; ri < rows.length; ri++) {
        var row = rows[ri];
        detailsHtml += '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid ' + (row.accent ? 'rgba(34,211,238,0.22)' : 'rgba(148,163,184,0.14)') + ';border-radius:12px;background:' + (row.accent ? 'rgba(34,211,238,0.08)' : 'rgba(255,255,255,0.02)') + ';">'
          + '<div style="display:flex;align-items:center;gap:10px;min-width:0;">'
          + '<span style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;color:' + (row.accent ? 'var(--accent,#22d3ee)' : 'var(--text-secondary,#94a3b8)') + ';background:rgba(148,163,184,0.08);flex:0 0 auto;">' + row.ico + '</span>'
          + '<span style="display:flex;flex-direction:column;min-width:0;">'
          + '<span style="font-size:13px;color:var(--text-secondary,#cbd5e1);line-height:1.25;">' + _escHtml(row.label) + '</span>'
          + (row.sub ? '<span style="font-size:11px;color:var(--text-tertiary,#94a3b8);line-height:1.2;">' + _escHtml(row.sub) + '</span>' : '')
          + '</span>'
          + '</div>'
          + '<strong style="font-size:16px;color:var(--text-primary,#f8fafc);font-variant-numeric:tabular-nums;">' + _escHtml(row.value) + '</strong>'
          + '</div>';
      }
      detailsHtml += '</div>';
      var meta = data.effectiveMeta || null;
      var deltas = meta && meta.deltas ? meta.deltas : null;
      if (deltas) {
        var defs = [
          ['windC', tdI18nText('widget.forecastFull.deltaWind', 'wind'), 'wind'],
          ['solarC', tdI18nText('widget.forecastFull.deltaSun', 'sun'), 'sun'],
          ['groundC', tdI18nText('widget.forecastFull.deltaGround', 'ground'), 'ground'],
          ['trajectoryC', tdI18nText('widget.forecastFull.deltaTrend', 'trend'), 'trend'],
          ['humidityC', tdI18nText('widget.forecastFull.deltaHumidity', 'humidity'), 'humidity'],
          ['terrainC', tdI18nText('widget.forecastFull.deltaTerrain', 'terrain'), 'terrain'],
          ['wetC', tdI18nText('widget.forecastFull.deltaWet', 'wet'), 'wet'],
          ['acclimationC', tdI18nText('widget.forecastFull.deltaAcclimation', 'acclimation'), 'ground']
        ];
        var chips = '';
        for (var di = 0; di < defs.length; di++) {
          var dv = _fmtDelta(deltas[defs[di][0]]);
          if (!dv) continue;
          var neg = String(dv).charAt(0) === '-';
          chips += '<span style="display:inline-flex;align-items:center;gap:6px;padding:6px 9px;border-radius:999px;background:' + (neg ? 'rgba(56,189,248,0.10)' : 'rgba(251,191,36,0.10)') + ';border:1px solid ' + (neg ? 'rgba(56,189,248,0.20)' : 'rgba(251,191,36,0.20)') + ';font:600 11px var(--font-mono,monospace);color:var(--text-primary,#e2e8f0);white-space:nowrap;">'
            + '<span style="display:inline-flex;align-items:center;color:' + (neg ? '#7dd3fc' : '#fcd34d') + ';">' + _svg(defs[di][2]) + '</span>'
            + _escHtml(defs[di][1] + ' ' + dv)
            + '</span>';
        }
        if (chips) {
          detailsHtml += '<div style="display:flex;flex-direction:column;gap:8px;">'
            + '<div style="display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.05em;">'
            + '<span style="display:inline-flex;align-items:center;color:var(--accent,#22d3ee);">' + _svg('active') + '</span>'
            + '<span>' + _escHtml(tdI18nText('widget.forecast.activeExplainAdjustments', 'Adjustments')) + '</span>'
            + '<span style="font-weight:600;text-transform:none;letter-spacing:0;color:var(--text-tertiary,#94a3b8);">· ' + _escHtml(realFeelLabel) + '</span>'
            + '</div>'
            + '<div style="display:flex;flex-wrap:wrap;gap:8px;">' + chips + '</div>'
            + '</div>';
        }
      }
      var bodyHtml = '<div style="font-size:13px;line-height:1.5;color:var(--text-primary,#e2e8f0);display:flex;flex-direction:column;gap:12px;">'
        + '<p style="margin:0;color:var(--text-secondary,#94a3b8);">' + _escHtml(intro) + '</p>'
        + detailsHtml
        + '</div>';
      try {
        if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
          window.globalShowSharedModal({ id: 'fc-active-temp-explain', title: title, bodyHtml: bodyHtml });
        }
      } catch (_) {}
    };
    if (_feelEl) {
      if (showRealFeel) {
        _feelEl.textContent = tdI18nText('widget.forecastFull.active', 'Real feel') + ' ' + effectiveNum + '°C';
        _feelEl.setAttribute('role', 'button');
        _feelEl.setAttribute('tabindex', '0');
        _feelEl.setAttribute('data-feel-kind', 'active');
        _feelEl.setAttribute('aria-label', tdI18nFmt('widget.forecast.activeExplainAria', 'Trip Dialed Real Feel: {temp}°. Tap to learn why.', { temp: String(effectiveNum) }));
        _feelEl.title = tdI18nText('widget.forecast.activeExplainTitle', 'Tap to learn why this is the Trip Dialed Real Feel temperature');
        _feelEl.style.cursor = 'pointer';
        _feelEl.__tdEnvFeelExplain = {
          airC: (typeof wxAll.temp === 'number') ? wxAll.temp : null,
          feelsC: feelNum,
          activeC: effectiveNum,
          effectiveMeta: dispEffectiveMeta || null
        };
        _feelEl.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); _showEnvFeelExplanation(_feelEl); };
        _feelEl.onkeydown = function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          if (ev.preventDefault) ev.preventDefault();
          _showEnvFeelExplanation(_feelEl);
        };
      } else if (showProviderFeel) {
        _feelEl.textContent = tdI18nText('designer.env.feel', 'feels like') + ' ' + feelNum + '°C';
        _feelEl.removeAttribute('role');
        _feelEl.removeAttribute('tabindex');
        _feelEl.removeAttribute('aria-label');
        _feelEl.removeAttribute('data-feel-kind');
        _feelEl.title = '';
        _feelEl.style.cursor = '';
        _feelEl.__tdEnvFeelExplain = null;
        _feelEl.onclick = null;
        _feelEl.onkeydown = null;
      } else {
        _feelEl.textContent = '';
        _feelEl.removeAttribute('role');
        _feelEl.removeAttribute('tabindex');
        _feelEl.removeAttribute('aria-label');
        _feelEl.removeAttribute('data-feel-kind');
        _feelEl.title = '';
        _feelEl.style.cursor = '';
        _feelEl.__tdEnvFeelExplain = null;
        _feelEl.onclick = null;
        _feelEl.onkeydown = null;
      }
    } else {
      setText('env-feel', '');
    }
    // Rain = precipitation PROBABILITY % (user request: "Rain 0 mm — it is
    // better to use rain probability"). The realtime "current" slot always
    // carries rain: 0 (the OWM current endpoint has no pop), so the first
    // day's slot probabilities (start/peak/cold — real pop-derived values)
    // are the honest reading when the payload has days[]; demo/seasonal
    // payloads carry the probability directly.
    var rainProb = (subDayAgg && typeof subDayAgg.rain === 'number')
      ? subDayAgg.rain
      : ((typeof wxAll.rain === 'number') ? wxAll.rain : null);
    if (!subDayAgg && wx && Array.isArray(wx.days) && wx.days[0] && typeof wx.days[0] === 'object') {
      var daySlots = [wx.days[0].start, wx.days[0].peak, wx.days[0].cold]
        .filter(function (s) { return s && typeof s.rain === 'number'; });
      if (daySlots.length) {
        rainProb = Math.max.apply(null, daySlots.map(function (s) { return s.rain; }));
      }
    }
    // Multi-day ranges: every tile becomes a lo–hi range across the window
    // (coldest low / warmest high handled by the banner line; the tiles
    // carry wind/rain ranges). Peak-risk value (the range max)
    // drives the color grading.
    var dispWind = (subDayAgg && typeof subDayAgg.wind === 'number') ? subDayAgg.wind : wxAll.wind;
    var windVal = (scopeAgg && scopeAgg.windHi != null) ? scopeAgg.windHi : dispWind;
    var rainVal = (scopeAgg && scopeAgg.rainHi != null) ? scopeAgg.rainHi : rainProb;
    // Direction renders as a rotated arrow so it survives the narrow tile;
    // the exact degrees ride on the tile title (hover).
    var _hasWindDeg = wxAll.windDeg != null && isFinite(Number(wxAll.windDeg));
    var _scopeWindTxt = (scopeAgg && scopeAgg.windLo != null && scopeAgg.windHi != null)
      ? (scopeAgg.windLo === scopeAgg.windHi
        ? scopeAgg.windLo + ' km/h'
        : scopeAgg.windLo + '–' + scopeAgg.windHi + ' km/h')
      : null;
    var _windLabel = _scopeWindTxt
      || (dispWind !== null ? Math.round(dispWind) + ' km/h' : '\u2014');
    // GUSTS: the steady wind is the value line, the scope's peak gust its own
    // line beneath (user request: "in the wind section we should include
    // GUSTS"). The scope decides which gust: the current slot on Now, the
    // selected day's peak, the window's peak. A provider that states none hides
    // the line — a 0 would read as "calm", which is the opposite claim.
    var _gustVal = (scopeAgg && scopeAgg.gustHi != null) ? scopeAgg.gustHi
      : (subDayAgg && subDayAgg.gust != null) ? subDayAgg.gust
      : (wxAll.gust != null ? wxAll.gust : null);
    var _gustTxt = (typeof _gustVal === 'number' && isFinite(_gustVal))
      ? tdI18nFmt('designer.env.gusts', 'Gusts {n} km/h', { n: String(Math.round(_gustVal)) })
      : '';
    var _gustEl = q('[data-bind="env-gust"]');
    if (_gustEl) {
      _gustEl.textContent = _gustTxt;
      _gustEl.hidden = !_gustTxt;
    }
    var windTileEl = q('[data-bind="env-wind"]');
    if (windTileEl) {
      windTileEl.textContent = _windLabel;
      if (_hasWindDeg) {
        windTileEl.setAttribute('data-wind-deg', Math.round(wxAll.windDeg));
        windTileEl.style.setProperty('--wind-deg', Math.round(wxAll.windDeg) + 'deg');
      } else {
        windTileEl.removeAttribute('data-wind-deg');
        windTileEl.style.setProperty('--wind-deg', '');
      }
      if (typeof windTileEl.setAttribute === 'function') {
        windTileEl.setAttribute('title',
          (_scopeWindTxt
            ? _scopeWindTxt.replace(' km/h', '')
            : (dispWind !== null ? String(Math.round(dispWind)) : ''))
          + ' km/h'
          + (_gustTxt ? ' · ' + _gustTxt.replace(' km/h', '') : '')
          + (_hasWindDeg ? ' · ' + Math.round(wxAll.windDeg) + '°' : ''));
      }
    }
    // Wind detail modal data + click wiring (user request: "super visual" wind modal).
    var _windDetailTile = windTileEl ? (windTileEl.closest ? windTileEl.closest('[data-td-wind-detail]') : null) : null;
    if (_windDetailTile) {
      var _windHourly = [];
      try {
        var _wxRawDetail = _aggRaw || wx || wxDemo || null;
        var _whForWind = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
        var _collectWindHourly = function (dayObj, dayKey, win) {
          if (!dayObj || !Array.isArray(dayObj.hourly)) return;
          var slots = dayObj.hourly;
          if (win && _whForWind && typeof _whForWind.filterHourlySlotsInWindow === 'function') {
            var filtered = _whForWind.filterHourlySlotsInWindow(slots, win, dayKey);
            if (filtered && filtered.length) slots = filtered;
          }
          for (var hi = 0; hi < slots.length && _windHourly.length < 48; hi++) {
            var hs = slots[hi];
            var hslot = (hs && hs.slot && typeof hs.slot === 'object') ? hs.slot : hs;
            if (!hslot || typeof hslot !== 'object') continue;
            var hw = (typeof hslot.wind === 'number' && isFinite(hslot.wind)) ? hslot.wind : null;
            if (hw == null) continue;
            var hdeg = (typeof hslot.windDeg === 'number' && isFinite(hslot.windDeg)) ? hslot.windDeg : null;
            var hg = (typeof hslot.gust === 'number' && isFinite(hslot.gust)) ? hslot.gust : null;
            var whenMs = null;
            if (_whForWind && typeof _whForWind.resolveSlotWhen === 'function') {
              try { whenMs = _whForWind.resolveSlotWhen(hs, dayKey); } catch (_) { whenMs = null; }
            }
            if (whenMs == null && typeof hslot.dt === 'number') whenMs = hslot.dt * 1000;
            if (whenMs == null && typeof hslot.time === 'number') whenMs = hslot.time;
            var label = '';
            if (whenMs != null) {
              var wd = new Date(whenMs);
              if (!isNaN(wd.getTime())) {
                try { label = wd.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
                catch (_) {
                  var _mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][wd.getMonth()] || '';
                  label = _mon + ' ' + wd.getDate() + ', ' + String(wd.getHours()).padStart(2, '0') + ':00';
                }
              }
            }
            if (!label && hslot.time != null) label = String(hslot.time);
            _windHourly.push({ label: label, wind: hw, gust: hg, windDeg: hdeg, whenMs: whenMs });
          }
        };
        if (_wxRawDetail && state && state.startDate && typeof tdEnvPayloadDayFor === 'function') {
          var _sd = new Date(state.startDate);
          if (!isNaN(_sd.getTime())) {
            if (_isNowScope) {
              var _nowKey = (typeof tdEnvDateKey === 'function') ? tdEnvDateKey(new Date()) : null;
              var _nowDay = _nowKey ? tdEnvPayloadDayFor(_wxRawDetail, _nowKey, 0) : null;
              if (_nowDay) _collectWindHourly(_nowDay, _nowKey, null);
            } else if (_scopeDayIdx >= 0) {
              var _dDay = new Date(_sd.getFullYear(), _sd.getMonth(), _sd.getDate() + _scopeDayIdx);
              var _dKey = (typeof tdEnvDateKey === 'function') ? tdEnvDateKey(_dDay) : null;
              var _dayObj = tdEnvPayloadDayFor(_wxRawDetail, _dKey, _scopeDayIdx);
              if (_dayObj) _collectWindHourly(_dayObj, _dKey, null);
            } else {
              var _daysCount = (typeof tdEnvCalendarDayCount === 'function') ? tdEnvCalendarDayCount(state) : Math.max(1, Math.ceil(typeof state.durationDays === 'number' ? state.durationDays : 1));
              var _win = null;
              if (typeof globalThis.tdTripEndDate === 'function') {
                var _ws = new Date(state.startDate);
                var _we = globalThis.tdTripEndDate(state);
                if (_we && !isNaN(_we.getTime()) && !isNaN(_ws.getTime())) {
                  _win = { startMs: _ws.getTime(), endMs: _we.getTime(), startKey: tdEnvDateKey ? tdEnvDateKey(_ws) : null, endKey: tdEnvDateKey ? tdEnvDateKey(_we) : null, subDay: (_we.getTime() - _ws.getTime()) < 86400000 };
                }
              }
              for (var di = 0; di < _daysCount && di < 14 && _windHourly.length < 48; di++) {
                var _diDate = new Date(_sd.getFullYear(), _sd.getMonth(), _sd.getDate() + di);
                var _diKey = (typeof tdEnvDateKey === 'function') ? tdEnvDateKey(_diDate) : null;
                var _diDay = tdEnvPayloadDayFor(_wxRawDetail, _diKey, di);
                if (_diDay) _collectWindHourly(_diDay, _diKey, _win && _win.subDay ? _win : null);
              }
            }
          }
        }
        _windHourly.sort(function (a, b) { return (a.whenMs || 0) - (b.whenMs || 0); });
      } catch (_) { _windHourly = []; }

      var _scopeLabel = '';
      try {
        if (_isNowScope) _scopeLabel = (typeof tdI18nText === 'function') ? tdI18nText('designer.env.day.now', 'Now') : 'Now';
        else if (_scopeDayIdx >= 0) _scopeLabel = (typeof tdI18nText === 'function') ? tdI18nText('designer.env.day', 'Day') + ' ' + (_scopeDayIdx + 1) : 'Day ' + (_scopeDayIdx + 1);
        else _scopeLabel = (typeof tdI18nText === 'function') ? tdI18nText('designer.env.day.all', 'Trip') : 'Trip';
      } catch (_) {}

      _windDetailTile.__tdWindDetail = {
        hasData: !!(wxAll && wxAll.temp !== null),
        speed: (typeof dispWind === 'number' && isFinite(dispWind)) ? dispWind : (wxAll && typeof wxAll.wind === 'number' ? wxAll.wind : null),
        gust: (typeof _gustVal === 'number' && isFinite(_gustVal)) ? _gustVal : null,
        windDeg: (_hasWindDeg && wxAll) ? wxAll.windDeg : null,
        scopeLabel: _scopeLabel,
        hourly: _windHourly
      };
      if (typeof _windDetailTile.setAttribute === 'function') {
        _windDetailTile.setAttribute('aria-label', (typeof tdI18nText === 'function') ? tdI18nText('designer.env.windDetailsAria', 'Open wind details') : 'Open wind details');
      }
      if (!_windDetailTile._tdWindWired) {
        _windDetailTile._tdWindWired = true;
        _windDetailTile.addEventListener('click', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenWindDetailModal === 'function') {
            globalThis.tdOpenWindDetailModal(_windDetailTile.__tdWindDetail);
          }
        });
        _windDetailTile.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenWindDetailModal === 'function') {
            globalThis.tdOpenWindDetailModal(_windDetailTile.__tdWindDetail);
          }
        });
      }
    }
    // Rain tile: chance is the VALUE line and the amount sits on its own line
    // beneath it (user request: "in the rain section we should include the
    // mm") — "60–80%" and "8 mm / 3h" answer different questions, so neither
    // is a suffix on the other. The scope's own peak amount is used (window,
    // selected day, or the current slot on Now); a block with no measured
    // amount hides the line rather than claiming "0 mm".
    var _rainAmt = (scopeAgg && scopeAgg.precipMm != null) ? scopeAgg.precipMm
      : (subDayAgg && subDayAgg.precipMm != null) ? subDayAgg.precipMm
      : (wxAll.precipMm != null ? wxAll.precipMm : null);
    var _rainAmtTxt = (typeof _rainAmt === 'number' && _rainAmt > 0)
      ? tdI18nFmt('designer.env.mm', '{mm} mm', {
        mm: String(_rainAmt >= 10 ? Math.round(_rainAmt) : Math.round(_rainAmt * 10) / 10)
      })
      : '';
    // A range that does not vary is noise, not information (the banner's own
    // rule for "18–18°C") — one day usually holds ONE probability, so "20–20%"
    // would read like a mistake beside the amount.
    var _rainProbTxt = scopeAgg && scopeAgg.rainLo != null && scopeAgg.rainHi != null
      ? (scopeAgg.rainLo === scopeAgg.rainHi
        ? scopeAgg.rainLo + '%'
        : scopeAgg.rainLo + '–' + scopeAgg.rainHi + '%')
      : (rainProb !== null ? Math.round(rainProb) + '%' : na);
    setText('env-rain', _rainProbTxt);
    // …and the amount on the tile's second line.
    var _rainMmEl = q('[data-bind="env-rain-mm"]');
    if (_rainMmEl) {
      _rainMmEl.textContent = _rainAmtTxt;
      _rainMmEl.hidden = !_rainAmtTxt;
    }
    // The wind tile's tooltip states both readings (and the exact degrees), so
    // the revealed pair is never ambiguous about which number is the gust.
    var _rainTileEl = q('[data-bind="env-rain"]');
    if (_rainTileEl && typeof _rainTileEl.setAttribute === 'function') {
      if (_rainAmtTxt) {
        _rainTileEl.setAttribute('title', tdI18nFmt('designer.env.rain.amountTitle',
          'Peak {mm} per 3-hour block', { mm: _rainAmtTxt }));
      } else {
        _rainTileEl.removeAttribute('title');
      }
    }
    // Rain detail modal data + click wiring.
    var _rainDetailTile = _rainTileEl ? (_rainTileEl.closest ? _rainTileEl.closest('[data-td-rain-detail]') : null) : (q ? q('[data-td-rain-detail]') : null);
    if (_rainDetailTile) {
      var _rainHourly = [];
      try {
        var _wxRawRain = _aggRaw || wx || wxDemo || null;
        var _whForRain = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
        var _collectRainHourly = function (dayObj, dayKey, win) {
          if (!dayObj || !Array.isArray(dayObj.hourly)) return;
          var slots = dayObj.hourly;
          if (win && _whForRain && typeof _whForRain.filterHourlySlotsInWindow === 'function') {
            var filtered = _whForRain.filterHourlySlotsInWindow(slots, win, dayKey);
            if (filtered && filtered.length) slots = filtered;
          }
          for (var hi = 0; hi < slots.length && _rainHourly.length < 48; hi++) {
            var hs = slots[hi];
            var hslot = (hs && hs.slot && typeof hs.slot === 'object') ? hs.slot : hs;
            if (!hslot || typeof hslot !== 'object') continue;
            var hrain = (typeof hslot.rain === 'number' && isFinite(hslot.rain)) ? hslot.rain : null;
            var hprecip = (typeof hslot.precipMm === 'number' && isFinite(hslot.precipMm)) ? hslot.precipMm : null;
            if (hrain == null && hprecip == null) continue;
            var whenMs = null;
            if (_whForRain && typeof _whForRain.resolveSlotWhen === 'function') {
              try { whenMs = _whForRain.resolveSlotWhen(hs, dayKey); } catch (_) { whenMs = null; }
            }
            if (whenMs == null && typeof hslot.dt === 'number') whenMs = hslot.dt * 1000;
            if (whenMs == null && typeof hslot.time === 'number') whenMs = hslot.time;
            var label = '';
            if (whenMs != null) {
              var wd = new Date(whenMs);
              if (!isNaN(wd.getTime())) {
                try { label = wd.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
                catch (_) {
                  var _rmon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][wd.getMonth()] || '';
                  label = _rmon + ' ' + wd.getDate() + ', ' + String(wd.getHours()).padStart(2, '0') + ':00';
                }
              }
            }
            if (!label && hslot.time != null) label = String(hslot.time);
            _rainHourly.push({ label: label, rain: hrain, precipMm: hprecip, whenMs: whenMs });
          }
        };
        if (_wxRawRain && state && state.startDate && typeof tdEnvPayloadDayFor === 'function') {
          var _sdR = new Date(state.startDate);
          if (!isNaN(_sdR.getTime())) {
            if (_isNowScope) {
              var _nowKeyR = (typeof tdEnvDateKey === 'function') ? tdEnvDateKey(new Date()) : null;
              var _nowDayR = _nowKeyR ? tdEnvPayloadDayFor(_wxRawRain, _nowKeyR, 0) : null;
              if (_nowDayR) _collectRainHourly(_nowDayR, _nowKeyR, null);
            } else if (_scopeDayIdx >= 0) {
              var _dDayR = new Date(_sdR.getFullYear(), _sdR.getMonth(), _sdR.getDate() + _scopeDayIdx);
              var _dKeyR = (typeof tdEnvDateKey === 'function') ? tdEnvDateKey(_dDayR) : null;
              var _dayObjR = tdEnvPayloadDayFor(_wxRawRain, _dKeyR, _scopeDayIdx);
              if (_dayObjR) _collectRainHourly(_dayObjR, _dKeyR, null);
            } else {
              var _daysCountR = (typeof tdEnvCalendarDayCount === 'function') ? tdEnvCalendarDayCount(state) : Math.max(1, Math.ceil(typeof state.durationDays === 'number' ? state.durationDays : 1));
              var _winR = null;
              if (typeof globalThis.tdTripEndDate === 'function') {
                var _wsR = new Date(state.startDate);
                var _weR = globalThis.tdTripEndDate(state);
                if (_weR && !isNaN(_weR.getTime()) && !isNaN(_wsR.getTime())) {
                  _winR = { startMs: _wsR.getTime(), endMs: _weR.getTime(), startKey: tdEnvDateKey ? tdEnvDateKey(_wsR) : null, endKey: tdEnvDateKey ? tdEnvDateKey(_weR) : null, subDay: (_weR.getTime() - _wsR.getTime()) < 86400000 };
                }
              }
              for (var diR = 0; diR < _daysCountR && diR < 14 && _rainHourly.length < 48; diR++) {
                var _diDateR = new Date(_sdR.getFullYear(), _sdR.getMonth(), _sdR.getDate() + diR);
                var _diKeyR = (typeof tdEnvDateKey === 'function') ? tdEnvDateKey(_diDateR) : null;
                var _diDayR = tdEnvPayloadDayFor(_wxRawRain, _diKeyR, diR);
                if (_diDayR) _collectRainHourly(_diDayR, _diKeyR, _winR && _winR.subDay ? _winR : null);
              }
            }
          }
        }
        _rainHourly.sort(function (a, b) { return (a.whenMs || 0) - (b.whenMs || 0); });
      } catch (_) { _rainHourly = []; }

      var _rainScopeLabel = '';
      try {
        if (_isNowScope) _rainScopeLabel = (typeof tdI18nText === 'function') ? tdI18nText('designer.env.day.now', 'Now') : 'Now';
        else if (_scopeDayIdx >= 0) _rainScopeLabel = (typeof tdI18nText === 'function') ? tdI18nText('designer.env.day', 'Day') + ' ' + (_scopeDayIdx + 1) : 'Day ' + (_scopeDayIdx + 1);
        else _rainScopeLabel = (typeof tdI18nText === 'function') ? tdI18nText('designer.env.day.all', 'Trip') : 'Trip';
      } catch (_) {}

      _rainDetailTile.__tdRainDetail = {
        hasData: !!(wxAll && wxAll.temp !== null),
        chance: (typeof rainProb === 'number' && isFinite(rainProb)) ? rainProb : null,
        chanceTxt: _rainProbTxt,
        precipMm: (typeof _rainAmt === 'number' && isFinite(_rainAmt)) ? _rainAmt : null,
        scopeLabel: _rainScopeLabel,
        hourly: _rainHourly
      };
      if (typeof _rainDetailTile.setAttribute === 'function') {
        _rainDetailTile.setAttribute('aria-label', (typeof tdI18nText === 'function') ? tdI18nText('designer.env.rainDetailsAria', 'Open rain details') : 'Open rain details');
      }
      if (!_rainDetailTile._tdRainWired) {
        _rainDetailTile._tdRainWired = true;
        _rainDetailTile.addEventListener('click', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenRainDetailModal === 'function') {
            globalThis.tdOpenRainDetailModal(_rainDetailTile.__tdRainDetail);
          }
        });
        _rainDetailTile.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenRainDetailModal === 'function') {
            globalThis.tdOpenRainDetailModal(_rainDetailTile.__tdRainDetail);
          }
        });
      }
    }

    // Conditions detail modal data + click wiring.
    var _condDetailTile = q ? q('[data-td-cond-detail]') : null;
    if (_condDetailTile) {
      var _condScopeLabel = _rainScopeLabel || '';
      _condDetailTile.__tdCondDetail = {
        hasData: !!(wxAll && wxAll.temp !== null),
        temp: (typeof wxAll.temp === 'number' && isFinite(wxAll.temp)) ? wxAll.temp : null,
        feel: (typeof feelNum === 'number' && isFinite(feelNum)) ? feelNum : null,
        realFeel: (showRealFeel && typeof effectiveNum === 'number' && isFinite(effectiveNum)) ? effectiveNum : null,
        condition: condTxt || '',
        humidity: (typeof wxAll.humidity === 'number' && isFinite(wxAll.humidity)) ? wxAll.humidity : null,
        clouds: (typeof wxAll.clouds === 'number' && isFinite(wxAll.clouds)) ? wxAll.clouds : null,
        uvi: (typeof wxAll.uvi === 'number' && isFinite(wxAll.uvi)) ? wxAll.uvi : null,
        wind: (typeof dispWind === 'number' && isFinite(dispWind)) ? dispWind : (wxAll && typeof wxAll.wind === 'number' ? wxAll.wind : null),
        gust: (typeof _gustVal === 'number' && isFinite(_gustVal)) ? _gustVal : null,
        rainProb: (typeof rainProb === 'number' && isFinite(rainProb)) ? rainProb : null,
        precipMm: (typeof _rainAmt === 'number' && isFinite(_rainAmt)) ? _rainAmt : null,
        scopeLabel: _condScopeLabel
      };
      if (typeof _condDetailTile.setAttribute === 'function') {
        _condDetailTile.setAttribute('aria-label', (typeof tdI18nText === 'function') ? tdI18nText('designer.env.conditionsDetailsOpenAria', 'Open conditions details') : 'Open conditions details');
      }
      if (!_condDetailTile._tdCondWired) {
        _condDetailTile._tdCondWired = true;
        _condDetailTile.addEventListener('click', function (ev) {
          var tEl = ev && ev.target;
          if (tEl && tEl.closest && tEl.closest('[data-bind="env-feel"]')) return;
          if (ev && ev.preventDefault) ev.preventDefault();
          if (typeof globalThis.tdOpenConditionsDetailModal === 'function') {
            globalThis.tdOpenConditionsDetailModal(_condDetailTile.__tdCondDetail);
          }
        });
        _condDetailTile.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          var tEl = ev.target;
          if (tEl && tEl.closest && tEl.closest('[data-bind="env-feel"]')) return;
          if (ev.preventDefault) ev.preventDefault();
          if (typeof globalThis.tdOpenConditionsDetailModal === 'function') {
            globalThis.tdOpenConditionsDetailModal(_condDetailTile.__tdCondDetail);
          }
        });
      }
    }

    setGrad('env-wind', 'wind', windVal != null ? windColor(windVal) : null);
    setGrad('env-rain', 'rain', rainVal != null ? rainColor(rainVal) : null);
    if (typeof tdEnvRenderCollapsedSummary === 'function') tdEnvRenderCollapsedSummary(card);
  } else {
    // No data — honest dashes everywhere.
    setText('env-temp-now', '\u2014');
    setText('env-wind', '\u2014');
    setText('env-rain', '\u2014');
    var _rainTileNoData = q('[data-bind="env-rain"]');
    if (_rainTileNoData && typeof _rainTileNoData.removeAttribute === 'function') {
      _rainTileNoData.removeAttribute('title');
    }
    var _rainDetailTileNoData = _rainTileNoData ? (_rainTileNoData.closest ? _rainTileNoData.closest('[data-td-rain-detail]') : null) : (q ? q('[data-td-rain-detail]') : null);
    if (_rainDetailTileNoData) {
      _rainDetailTileNoData.__tdRainDetail = { hasData: false, chance: null, chanceTxt: '', precipMm: null, scopeLabel: '', hourly: [] };
      if (typeof _rainDetailTileNoData.setAttribute === 'function') {
        _rainDetailTileNoData.setAttribute('aria-label', (typeof tdI18nText === 'function') ? tdI18nText('designer.env.rainDetailsAria', 'Open rain details') : 'Open rain details');
      }
      if (!_rainDetailTileNoData._tdRainWired) {
        _rainDetailTileNoData._tdRainWired = true;
        _rainDetailTileNoData.addEventListener('click', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenRainDetailModal === 'function') {
            globalThis.tdOpenRainDetailModal(_rainDetailTileNoData.__tdRainDetail);
          }
        });
        _rainDetailTileNoData.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenRainDetailModal === 'function') {
            globalThis.tdOpenRainDetailModal(_rainDetailTileNoData.__tdRainDetail);
          }
        });
      }
    }
    var _condDetailTileNoData = q ? q('[data-td-cond-detail]') : null;
    if (_condDetailTileNoData) {
      _condDetailTileNoData.__tdCondDetail = { hasData: false, temp: null, feel: null, realFeel: null, condition: '', humidity: null, clouds: null, uvi: null, wind: null, gust: null, rainProb: null, precipMm: null, scopeLabel: '' };
      if (typeof _condDetailTileNoData.setAttribute === 'function') {
        _condDetailTileNoData.setAttribute('aria-label', (typeof tdI18nText === 'function') ? tdI18nText('designer.env.conditionsDetailsOpenAria', 'Open conditions details') : 'Open conditions details');
      }
      if (!_condDetailTileNoData._tdCondWired) {
        _condDetailTileNoData._tdCondWired = true;
        _condDetailTileNoData.addEventListener('click', function (ev) {
          var tEl = ev && ev.target;
          if (tEl && tEl.closest && tEl.closest('[data-bind="env-feel"]')) return;
          if (ev && ev.preventDefault) ev.preventDefault();
          if (typeof globalThis.tdOpenConditionsDetailModal === 'function') {
            globalThis.tdOpenConditionsDetailModal(_condDetailTileNoData.__tdCondDetail);
          }
        });
        _condDetailTileNoData.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          var tEl = ev.target;
          if (tEl && tEl.closest && tEl.closest('[data-bind="env-feel"]')) return;
          if (ev.preventDefault) ev.preventDefault();
          if (typeof globalThis.tdOpenConditionsDetailModal === 'function') {
            globalThis.tdOpenConditionsDetailModal(_condDetailTileNoData.__tdCondDetail);
          }
        });
      }
    }
    // No payload, no second lines: the sub-readings are hidden with the value
    // they qualify (a gust or an amount beside a dash would be a fact from a
    // payload this card just refused to show).
    var _gustNoData = q('[data-bind="env-gust"]');
    if (_gustNoData) { _gustNoData.textContent = ''; _gustNoData.hidden = true; }
    var _rainMmNoData = q('[data-bind="env-rain-mm"]');
    if (_rainMmNoData) { _rainMmNoData.textContent = ''; _rainMmNoData.hidden = true; }
    var _windTileNoData = q('[data-bind="env-wind"]');
    if (_windTileNoData && typeof _windTileNoData.removeAttribute === 'function') {
      _windTileNoData.removeAttribute('title');
    }
    var _windDetailTileNoData = _windTileNoData ? (_windTileNoData.closest ? _windTileNoData.closest('[data-td-wind-detail]') : null) : (q ? q('[data-td-wind-detail]') : null);
    if (_windDetailTileNoData) {
      _windDetailTileNoData.__tdWindDetail = { hasData: false, speed: null, gust: null, windDeg: null, scopeLabel: '', hourly: [] };
      if (typeof _windDetailTileNoData.setAttribute === 'function') {
        _windDetailTileNoData.setAttribute('aria-label', (typeof tdI18nText === 'function') ? tdI18nText('designer.env.windDetailsAria', 'Open wind details') : 'Open wind details');
      }
      if (!_windDetailTileNoData._tdWindWired) {
        _windDetailTileNoData._tdWindWired = true;
        _windDetailTileNoData.addEventListener('click', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenWindDetailModal === 'function') {
            globalThis.tdOpenWindDetailModal(_windDetailTileNoData.__tdWindDetail);
          }
        });
        _windDetailTileNoData.addEventListener('keydown', function (ev) {
          if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          if (typeof globalThis.tdOpenWindDetailModal === 'function') {
            globalThis.tdOpenWindDetailModal(_windDetailTileNoData.__tdWindDetail);
          }
        });
      }
    }
    var _feelElNoData = q('[data-bind="env-feel"]');
    if (_feelElNoData) {
      _feelElNoData.textContent = '';
      _feelElNoData.removeAttribute('role');
      _feelElNoData.removeAttribute('tabindex');
      _feelElNoData.removeAttribute('aria-label');
      _feelElNoData.removeAttribute('data-feel-kind');
      _feelElNoData.title = '';
      _feelElNoData.style.cursor = '';
      _feelElNoData.__tdEnvFeelExplain = null;
    }
    setText('env-cond', '');
    setText('env-cond-ico', '🌡️');
    setGrad('env-temp-now', '', null);
    setGrad('env-wind', '', null);
    setGrad('env-rain', '', null);
    if (typeof tdEnvRenderCollapsedSummary === 'function') tdEnvRenderCollapsedSummary(card);
  }
  // The condition WORD follows the scope, but it is no longer the band's
  // heading (user request 2026-11-10: the caption repeated the condition tile).
  // The cap is a static "Conditions" label; the word stays on the reading it
  // describes (visually hidden — the icon states it). A ONE-day scope restates
  // that day's own condition; the window has no single condition to claim, so
  // the word is cleared rather than printing a sentence about variability.
  var wxCondEl = q('[data-bind="env-cond"]');
  if (scopeAgg && wxCondEl) {
    if (scopeAgg.days > 1) {
      // The ICON is deliberately left as the payload's own here: the reading
      // is about the window, not about one condition.
      wxCondEl.textContent = '';
    } else if (scopeAgg.condition) {
      wxCondEl.textContent = scopeAgg.condition;
      var wxCondIcoEl = q('[data-bind="env-cond-ico"]');
      if (wxCondIcoEl) wxCondIcoEl.textContent = tdEnvCondIcon(scopeAgg.condition);
    }
  }
  // Weather grid visibility: a live card must have a real payload for the
  // selected location before its data grid is shown. Sun times alone are
  // not weather data; using them as the visibility signal left the grid
  // visible with only empty dashes after an app restart missed the initial
  // forecast event. Demo/seasonal values remain visible only when live
  // weather is not active and the renderer actually has a payload.
  var weatherGrid = card.querySelector('#td-env-weather-grid');
  var showWeather = !!wxAll && (
    (hasReal && hasForLoc) ||
    !!wxDemo ||
    (!weatherLive && !!sun && !!prevDate)
  );
  if (weatherGrid) weatherGrid.hidden = !showWeather;

  // Demo vs live chrome: tint the card so demo data reads as a preview
  // (the badge/notice were removed per user request; the tiles carry their
  // own color grading).
  card.classList.toggle('td-env-demo', !weatherLive);
  // Fade-in data rows when real weather for the selected location arrives.
  card.classList.toggle('td-env-loaded', hasReal && hasForLoc);

  var wpStrip = card.querySelector('#td-env-waypoints');
  var wpList = card.querySelector('#td-env-waypoints-list');
  if (wpStrip && wpList && state) {
    // Rendered in TRAVEL order — the intermediate stops, then the end point.
    // The "→" connectors are read as a path, so destination-first listed a
    // round trip backwards (and disagreed with the forecast-location chips
    // directly above, which run Home → stops → Destination).
    // Icons come from the applied route's own waypoint types through the
    // shared RouteUiHelpers catalog when a route is loaded, so a stop tagged
    // ⛺/💧 on the map reads the same here; hand-entered stops (no route) keep
    // the generic stop glyph.
    var wpRoute = (canvasEl && canvasEl._tdRoute) ? canvasEl._tdRoute : null;
    var wpRouteWps = (wpRoute && wpRoute.waypoints) ? wpRoute.waypoints : null;
    var _RUwp = (typeof window !== 'undefined' && window.RouteUiHelpers) ? window.RouteUiHelpers : null;
    var wpIcoFor = function (idx, fallback) {
      if (!wpRouteWps || !_RUwp || typeof _RUwp.pointTypeIcon !== 'function') return fallback;
      var w = wpRouteWps[idx];
      return (w ? _RUwp.pointTypeIcon(w) : null) || fallback;
    };
    var wps = [];
    // Times come from the TRAIL TIMELINE's own schedule (user request: the
    // estimated time "should come from the trail timeline feature") — the
    // authored draft.itinerarySchedule when there is one, else the seam's
    // derived schedule. That schedule also knows the RETURN leg of a round
    // trip, so this band and the Trail chronology cannot disagree about which
    // stops exist or when the day ends.
    var _TIS = (typeof window !== 'undefined') ? window.TripItinerarySchedule : null;
    var _sched = null;
    var _schedDerived = false;
    if (_TIS) {
      try {
        if (typeof _TIS.readTripItinerarySchedule === 'function') _sched = _TIS.readTripItinerarySchedule(state);
      } catch (_) { _sched = null; }
      if (!_sched || !Array.isArray(_sched.stops) || !_sched.stops.length) {
        try {
          _sched = (typeof _TIS.deriveItinerarySchedule === 'function') ? _TIS.deriveItinerarySchedule(state) : null;
          _schedDerived = !!(_sched && Array.isArray(_sched.stops) && _sched.stops.length);
        } catch (_) { _sched = null; }
      }
      if (!_sched || !Array.isArray(_sched.stops)) _sched = null;
    }
    var _schedStops = (_sched && Array.isArray(_sched.stops)) ? _sched.stops : [];
    var _schedReturn = null;
    for (var _ri = 0; _ri < _schedStops.length; _ri++) {
      if (_schedStops[_ri] && String(_schedStops[_ri].kind) === 'return') { _schedReturn = _schedStops[_ri]; break; }
    }
    var _schedTime = function (entry, preferDeparture) {
      if (!entry) return '';
      var iso = preferDeparture
        ? (entry.plannedDepartureAt || entry.plannedArrivalAt)
        : (entry.plannedArrivalAt || entry.plannedDepartureAt);
      if (!iso || !_TIS || typeof _TIS.formatScheduleTime !== 'function') return '';
      var out = '';
      try { out = _TIS.formatScheduleTime(iso) || ''; } catch (_) { out = ''; }
      return String(out);
    };
    // The START leads the chain. Listing stops from the first STOP onwards
    // made the trip read as origin-less, so the card disagreed with the Where
    // section it describes — the reader had picked ciudad real → stop →
    // destination and the card showed only stop → destination (user report
    // 2026-11). The start's glyph comes from the route's own first waypoint
    // when a route is loaded, else the generic pin.
    var _envOriginName = (typeof tdEnvSelectedLocLabel === 'function')
      ? (tdEnvSelectedLocLabel(state, 'origin') || state.origin)
      : state.origin;
    if (_envOriginName) {
      wps.push({ label: _envOriginName, primary: false, ico: wpIcoFor(0, '📍'), time: _schedTime(_schedStops[0], true), kind: 'start' });
    }
    if (state.destinations && state.destinations.length) {
      for (var wi = 0; wi < state.destinations.length; wi++) {
        var wName = state.destinations[wi];
        if (!wName) continue;
        wps.push({ label: wName, primary: false, ico: wpIcoFor(wi + 1, '⛰️'), time: _schedTime(_schedStops[wi + 1], false), kind: 'stop' });
      }
    }
    if (state.destination) {
      // The end point sits at the last route waypoint index; a destination
      // typed by hand is a single-waypoint route in the same indexing.
      var lastIdx = wpRouteWps && wpRouteWps.length >= 2 ? wpRouteWps.length - 1 : 1;
      var _endRowIdx = wps.length;
      wps.push({ label: tdEnvSelectedLocLabel(state, 'destination') || state.destination, primary: true, ico: wpIcoFor(lastIdx, '🏔️'), time: _schedTime(_schedStops[_endRowIdx], false), kind: 'destination' });
    }
    // A ROUND TRIP comes home (user request): the start is stated AGAIN as the
    // last row, with the schedule's return ETA. The synthetic `wp-return` stop
    // is a ROLE, never a second destination — it closes the list, it does not
    // compete with the highlighted end point.
    if (state.roundTrip && wps.length >= 2) {
      // The row SAYS it is the return (user request 2026-11-17: "if round trip
      // it should mention the return destination"): repeating the start's name
      // alone read as a second destination. The place stays named, so the
      // return leg's destination is explicit.
      var _returnPlace = _envOriginName || state.origin || 'Start';
      wps.push({
        label: _t('designer.env.wp.returnTo', 'Return to {place}').replace('{place}', _returnPlace),
        primary: false, ico: '🏁', time: _schedTime(_schedReturn, false), kind: 'return'
      });
    }
    if (wps.length >= 2) {
      var _wpSvgOpen = '<svg class="ul-ico-svg td-env-wp-svg" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
      var _wpIcoHtml = function (ico, primary) {
        var raw = String(ico == null ? '' : ico);
        if (raw.indexOf('<svg') !== -1) return '<span class="td-env-wp-ico" aria-hidden="true">' + raw + '</span>';
        var svg = '';
        // Compare by CODE POINT, not by literal: the same mountain arrives with
        // and without U+FE0F depending on who wrote it, and a bare literal in
        // this file is what the emoji audit flags (a bare pictograph asks for a
        // text glyph no ordinary font carries, so some platforms draw a boxed
        // hex). Stripping the selector first keeps BOTH spellings matching the
        // stroke icon while the source carries no pictograph at all.
        var rawIco = raw.replace(/\uFE0F/g, '');
        if (rawIco === String.fromCodePoint(0x26F0) || rawIco === String.fromCodePoint(0x1F3D4)) {
          svg = _wpSvgOpen + '<path d="M2 19h20"></path><path d="M9.5 18.5 14 9l4.5 9.5"></path><path d="M4.5 18.5 8 12l1.6 2.7"></path></svg>';
        } else if (raw === '📍' || raw === '🚩') {
          svg = _wpSvgOpen + '<path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z"></path><circle cx="12" cy="11" r="2"></circle></svg>';
        } else if (raw === '🏁') {
          svg = _wpSvgOpen + '<path d="M5 21V4"></path><path d="M5 4h14l-3 4.5 3 4.5H5z"></path></svg>';
        }
        if (svg) return '<span class="td-env-wp-ico" aria-hidden="true">' + svg + '</span>';
        return '<span class="td-env-wp-ico" aria-hidden="true">' + esc(raw) + '</span>';
      };
      // ONE ROW PER STOP, stacked (user request: "place the route destinations
      // and waypoints in vertical"). A row carries place + its schedule time;
      // there is no arrow glyph because travel order is the list order.
      var wpHtml = '';
      for (var wj = 0; wj < wps.length; wj++) {
        var _row = wps[wj];
        var _rowCls = 'td-env-wp' + (_row.primary ? ' td-env-wp-primary' : '') + (_row.kind === 'return' ? ' td-env-wp-return' : '');
        var _rowTitle = _row.kind === 'return'
          ? ' title="' + esc(_t('designer.env.wp.return', 'Return to start')) + '"' : '';
        var _timeHtml = '';
        if (_row.time) {
          var _timeTitle = _schedDerived
            ? ' title="' + esc(_t('designer.env.wp.estTitle', 'Estimated from your plan (trail timeline)')) + '"' : '';
          _timeHtml = '<span class="td-env-wp-time"' + _timeTitle + '>' + (_schedDerived ? '~' : '') + esc(_row.time) + '</span>';
        }
        wpHtml += '<span class="' + _rowCls + '"' + _rowTitle + '>'
          + _wpIcoHtml(_row.ico, _row.primary) + '<span class="td-env-wp-lbl">' + esc(_row.label) + '</span>' + _timeHtml + '</span>';
      }
      wpList.innerHTML = wpHtml;
      wpStrip.hidden = false;
    } else {
      wpStrip.hidden = true;
      wpList.innerHTML = '';
    }
  }

  // ── Best-to-see meta rows (user request 2026-09) ───────────────────
  // Sunrise/Sunset rows (sun card) + the lunar card each carry a compact
  // "Best to see · HH:MM" line with a small clarity bar. The bar answers
  // "how clear is the sky at that minute" = 100 − cloud cover %, read from
  // the hourly slot of the payload covering the selected location (real or
  // demo); the unified/day-level payload is the fallback so seasonal
  // previews still read. Values are safe formatted numbers only — the
  // meta is innerHTML of internally-generated markup.
  var seeLabel = tdI18nText('designer.env.seeBest', 'Best to see');
  var seeFromLabel = tdI18nText('designer.env.seeFrom', 'from');
  var seePayload = (hasReal && hasForLoc) ? wx : wxDemo;
  var _whSee = (typeof window !== 'undefined' && window.WeatherHazards) ? window.WeatherHazards : null;
  var _dayKeyOf = function (d) {
    var dt = (d instanceof Date && !isNaN(d.getTime())) ? d : new Date(d);
    if (isNaN(dt.getTime())) return null;
    if (_whSee && typeof _whSee.dateKeyOfDate === 'function') {
      try { return _whSee.dateKeyOfDate(dt); } catch (_) {}
    }
    var mo = dt.getMonth() + 1;
    var da = dt.getDate();
    return dt.getFullYear() + '-' + (mo < 10 ? '0' : '') + mo + '-' + (da < 10 ? '0' : '') + da;
  };
  var _payloadDayFor = function (dayKey) {
    if (!seePayload || typeof seePayload !== 'object' || !Array.isArray(seePayload.days)) return null;
    for (var _pdi = 0; _pdi < seePayload.days.length; _pdi++) {
      var _pd = seePayload.days[_pdi];
      if (!_pd || typeof _pd !== 'object') continue;
      var _k = null;
      if (_whSee && typeof _whSee.dateKeyOfDate === 'function' && typeof _pd.dt === 'number') {
        try { _k = _whSee.dateKeyOfDate(new Date(_pd.dt * 1000)); } catch (_) {}
      }
      if (!_k && _pd.date) _k = String(_pd.date).slice(0, 10);
      if (!_k && typeof _pd.dt === 'number') _k = _dayKeyOf(new Date(_pd.dt * 1000));
      if (_k === dayKey) return _pd;
    }
    return null;
  };
  var _cloudAtMinute = function (minute) {
    if (!sun || !prevDate) return null;
    var key = _dayKeyOf(new Date(prevDate));
    if (key) {
      var _day = _payloadDayFor(key);
      if (_day && Array.isArray(_day.hourly)) {
        var _bestC = null;
        var _bestGap = null;
        for (var _si = 0; _si < _day.hourly.length; _si++) {
          var _slot = _day.hourly[_si];
          if (!_slot || typeof _slot !== 'object') continue;
          var _in = (_slot.slot && typeof _slot.slot === 'object') ? _slot.slot : _slot;
          if (!_in || typeof _in !== 'object') continue;
          var _whenMs = null;
          if (_whSee && typeof _whSee.resolveSlotWhen === 'function') {
            try { _whenMs = _whSee.resolveSlotWhen(_slot, key); } catch (_) { _whenMs = null; }
          }
          if (_whenMs == null && typeof _in.dt === 'number') _whenMs = _in.dt * 1000;
          if (_whenMs == null && typeof _in.time === 'number') _whenMs = _in.time;
          if (_whenMs == null) continue;
          var _wd = new Date(_whenMs);
          if (isNaN(_wd.getTime())) continue;
          var _hm = _wd.getHours() * 60 + _wd.getMinutes();
          var _gap = Math.abs(_hm - minute);
          if (_bestGap != null && _gap >= _bestGap) continue;
          var _cl = Number(_in.clouds);
          if (!isFinite(_cl)) continue;
          _bestC = _cl;
          _bestGap = _gap;
        }
        if (_bestC != null) return _bestC;
      }
    }
    // Unified/day-level fallback (demo + deterministic seasonal previews;
    // live payloads without in-window hourly slots).
    if (wxAll && typeof wxAll.clouds === 'number') return wxAll.clouds;
    return null;
  };
  var _setSee = function (bind, minute, fromLabel) {
    var el = q('[data-bind="' + bind + '"]');
    if (!el) return;
    if (minute == null) {
      el.hidden = true;
      el.innerHTML = '';
      if (typeof el.removeAttribute === 'function') el.removeAttribute('title');
      return;
    }
    var cloud = _cloudAtMinute(minute);
    var score = (cloud == null) ? null : Math.max(0, Math.min(100, Math.round(100 - cloud)));
    var band = (score == null) ? ''
      : (score >= 85 ? 'excellent' : (score >= 65 ? 'good' : (score >= 40 ? 'moderate' : 'poor')));
    var timeTxt = fmt(minute);
    var html = '<span class="td-env-see-copy">' + esc(seeLabel) + ' · <b>'
      + (fromLabel ? esc(fromLabel) + ' ' : '') + esc(timeTxt) + '</b></span>';
    if (score != null) {
      html += '<span class="td-env-see-track" aria-hidden="true"><span class="td-env-see-fill ' + band + '" style="width:' + score + '%"></span></span>'
        + '<span class="td-env-see-val">' + score + '%</span>';
    }
    el.innerHTML = html;
    el.hidden = false;
    if (typeof el.setAttribute === 'function') {
      if (cloud != null) {
        el.setAttribute('title', tdI18nText('designer.env.seeTip', 'Cloud cover {c}% at {t}')
          .replace('{c}', String(Math.round(cloud)))
          .replace('{t}', timeTxt));
      } else {
        el.removeAttribute('title');
      }
    }
  };
  // Lunar row: only when the trip window actually holds a dark hour AND the
  // moon is full-grade (≥92% illum — rises around dusk, visible all night),
  // the meta names the first dark moment inside the window. Other phases are
  // left to the copy line — we never fabricate a clock time we can't derive
  // locally for a waning/quarter moon.
  var _lunarSeeMin = null;
  if (lunar && typeof lunar.illumination === 'number' && lunar.illumination >= 92 && sun && state && state.startDate) {
    var _st = new Date(state.startDate);
    if (!isNaN(_st.getTime())) {
      var _stMin = _st.getHours() * 60 + _st.getMinutes();
      var _durN = (typeof state.durationDays === 'number' && isFinite(state.durationDays)) ? state.durationDays : 1;
      var _durCeil = Math.max(1, Math.ceil(_durN));
      var _prev = new Date(prevDate);
      var _sameDay = !isNaN(_prev.getTime()) &&
        _prev.getFullYear() === _st.getFullYear() &&
        _prev.getMonth() === _st.getMonth() &&
        _prev.getDate() === _st.getDate();
      if (_sameDay) {
        if (_stMin >= sun.sunset) {
          // Trip starts after dark — dark from minute 0 (e.g. a 21:02 start).
          _lunarSeeMin = _stMin;
        } else if (_durCeil >= 2) {
          // Multi-day: the start-day evening + the full middle nights are in
          // the window.
          _lunarSeeMin = sun.sunset;
        } else if (_durN < 1) {
          // Quick trip starting before dark: in-window only when it still
          // runs past that evening's sunset.
          var _endAbs = _stMin + _durN * 1440;
          if (Math.floor(_endAbs / 1440) >= 1 || (_endAbs % 1440) > sun.sunset) {
            _lunarSeeMin = Math.max(_stMin, sun.sunset);
          }
        }
        // A 1-day trip (duration = 1) ends at sunset − 30 — no night, so no
        // lunar best-moment line.
      } else if (!isNaN(_prev.getTime())) {
        // Browsing a non-start day of a multi-day trip: evenings belong to
        // the window for every day except the final one (ends at sunset−30).
        var _startDay0 = new Date(_st.getFullYear(), _st.getMonth(), _st.getDate()).getTime();
        var _prevDay0 = new Date(_prev.getFullYear(), _prev.getMonth(), _prev.getDate()).getTime();
        var _lastDay0 = _startDay0 + (_durCeil - 1) * 86400000;
        if (_prevDay0 >= _startDay0 && _prevDay0 < _lastDay0) _lunarSeeMin = sun.sunset;
      }
    }
  }
  _setSee('env-lunar-see', _lunarSeeMin, seeFromLabel);

  // v2: trip range, day strip, best times, freshness, demo badge,
  // location selector, risks, refresh.
  // The range line is independent of weather availability — the card's
  // top row shows when the trip runs even before a forecast exists.
  if (typeof tdEnvRenderTripRange === 'function') tdEnvRenderTripRange(card, state);
  // The payload is passed so each day chip can state that day's own rain in its
  // accessible name (its visible one-line label never depends on it).
  tdEnvRenderDayStrip(card, state, _aggRaw);
  tdEnvRenderBestTimes(card, state, sun, canvasEl);
  tdEnvRenderFreshness(card, state, wx);
  tdEnvRenderDemoBadge(card);
  tdEnvRenderLocationSelector(card, state);
  if (typeof tdEnvRenderEnvelope === 'function') {
    tdEnvRenderEnvelope(card);
    // Bounded multi-cell envelope fetch (deduped per trip — it returns the
    // cached envelope immediately for the same trip). Never blocks the card;
    // it re-renders the strip when it lands.
    if (typeof tdEnvFetchTripEnvelope === 'function') {
      try { tdEnvFetchTripEnvelope(state); } catch (_) { /* best-effort */ }
    }
  }
  tdEnvRenderRisks(card, state, wx);
  // The score grades the payload THIS CARD is displaying — including the demo
  // payload. `wx` is the real seam (null in demo mode), so passing only that
  // made the scorer fetch its own reading: the card listed a 37 °C heatwave
  // from the demo scenario while the score beside it read 100/100 off the
  // default clear one. `wxDemo` is the exact payload the numbers above came
  // from, so the score and the risks can no longer describe different weather.
  if (typeof tdEnvRenderTripScore === 'function') tdEnvRenderTripScore(card, state, wx || wxDemo);
  if (typeof tdEnvRenderNowcast === 'function') tdEnvRenderNowcast(card, wx);
  tdWireEnvRefresh(card);
  // LAST, because it reads what every pass above decided: which blocks are on
  // screen (a band disappears when its own content is hidden), whether the
  // secondary line holds anything, and the scope the caption attributes the
  // numbers to.
  if (typeof tdEnvSyncBands === 'function') tdEnvSyncBands(card, state);
  // The Details condition strip states the SAME scope: its Min/Max/Wind pills
  // resolve the preview day or trip window through tdEnvScopeAggregate, so a
  // day-chip (or Now/Trip-chip) tap that repaints only this card left the strip
  // on the previous day's numbers — pills that never moved (user report
  // 2026-10-18). Re-render it here, in the ONE pipeline every scope change and
  // every weather landing runs through.
  try {
    if (typeof tdRefreshDetailConditions === 'function' && typeof document !== 'undefined') {
      var _detailRoot = document.getElementById('shell-canvas') || document.getElementById('td-canvas') || null;
      // Hand over the weather THIS card just rendered (raw payload + the
      // unified current reading). The strip states the card's own numbers; a
      // second read of "the weather" is how it ended up with none — or with a
      // different place's — while the card above it showed a full set.
      if (_detailRoot) tdRefreshDetailConditions(_detailRoot, state, { wx: _aggRaw, wxAll: wxAll });
    }
  } catch (_) { /* the conditions card itself already rendered */ }
};

globalThis.tdRefreshInspector = function tdRefreshInspector(canvasEl) {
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
    if (mapZoom) mapZoom.textContent = tdResolveBadgeText('designer.insp.map.locPin', 'Start point pinned');
  } else {
    if (mapPill) mapPill.textContent = tdResolveBadgeText('designer.insp.map.noOrigin', '⏳ No origin');
    if (mapPin) mapPin.style.display = 'none';
    if (mapCoords) mapCoords.textContent = '—';
    if (mapZoom) mapZoom.textContent = tdResolveBadgeText('designer.insp.map.setOrigin', 'Set an origin to pin the map');
  }
  // T.8/T.9: init real Leaflet map when origin has coordinates.
  tdTryInitLeafletMap(inspRoot, state);

  // ── Forecast Glance ───────────────────────────────────────────────
  var fcSource = inspRoot.querySelector('[data-bind="insp-fc-source"]');
  if (state.forecastSource === 'live') {
    if (fcSource) fcSource.textContent = tdResolveBadgeText('designer.insp.forecast.sourceLive', 'Live · OpenWeather');
    // P5.5: show pseudo-random instantly (no flicker), then replace with
    // real weather from the server RPC when the Promise resolves.
    tdInspSetFakeForecast(inspRoot, state);
    tdFetchRealForecast(inspRoot, state);
  } else if (state.forecastSource === 'mock') {
    if (fcSource) fcSource.textContent = tdResolveBadgeText('designer.insp.forecast.sourceMock', 'Mock · Simulator');
    tdInspSetFakeForecast(inspRoot, state);
  } else {
    if (fcSource) fcSource.textContent = tdResolveBadgeText('designer.insp.forecast.sourceNone', 'No source selected');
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
};

// ── Trip Summary collapse (user request) ─────────────────────────────
// The summary card is tall (one row per field) and the canvas-side copy
// sits next to the sections it summarizes, so it gets the canonical
// chevron + .collapsed toggle its siblings (Conditions / Sun / Risks /
// Presets) already have. The state is REMEMBERED — a designer that opens
// with the card collapsed must keep it collapsed on the next visit, and
// the collapsed header still answers the only question worth asking at a
// glance (the required-field counter, which rides in the head).
//
// Read through the versioned storage helper (AGENTS §4.3) with a
// fail-open read: only a stored `true` collapses the card, so a malformed
// or foreign value can never hide the summary with no visible cause.
// Without the helper (classic vm harness, a shell that has not loaded it)
// the toggle still works for the session — it just is not remembered.
var TD_SUMMARY_COLLAPSED_KEY = 'td_designer_summary_collapsed';

function _tdReadSummaryCollapsed() {
  try {
    var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
    if (!st || typeof st.get !== 'function') return false;
    return st.get(TD_SUMMARY_COLLAPSED_KEY, false) === true;
  } catch (_) { return false; }
}

function _tdPersistSummaryCollapsed(collapsed) {
  try {
    var st = typeof window !== 'undefined' ? window.TripDialedStorage : null;
    if (st && typeof st.set === 'function') st.set(TD_SUMMARY_COLLAPSED_KEY, !!collapsed);
  } catch (_) { /* quota / private mode — the toggle itself still worked */ }
}

/** Paint the remembered state onto one summary card (idempotent). */
function _tdApplySummaryCollapsed(card) {
  if (!card || !card.classList) return;
  var collapsed = _tdReadSummaryCollapsed();
  card.classList.toggle('collapsed', collapsed);
  var head = card.querySelector ? card.querySelector('#td-summary-head-toggle') : null;
  if (head && typeof head.setAttribute === 'function') {
    head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
}

/** The canonical toggle, shared by every entry point (head click + keydown). */
globalThis.tdToggleSummaryCard = function tdToggleSummaryCard(card) {
  if (!card || !card.classList) return;
  var collapsed = card.classList.toggle('collapsed');
  var head = card.querySelector ? card.querySelector('#td-summary-head-toggle') : null;
  if (head && typeof head.setAttribute === 'function') {
    head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
  _tdPersistSummaryCollapsed(collapsed);
};

/** Wire the head as the toggle (once per element) and restore the
 *  remembered state. Called from tdRefreshTripSummary, which is the single
 *  refresh path for BOTH summary card hosts (canvas + inspector). */
globalThis.tdWireSummaryCardToggle = function tdWireSummaryCardToggle(rootEl) {
  var card = null;
  try {
    card = rootEl && typeof rootEl.querySelector === 'function'
      ? (rootEl.classList && rootEl.classList.contains('td-summary-card')
        ? rootEl : rootEl.querySelector('.td-summary-card'))
      : null;
  } catch (_) { card = null; }
  if (!card) return;
  var head = (typeof card.querySelector === 'function') ? card.querySelector('#td-summary-head-toggle') : null;
  if (head && !head.__wired) {
    head.__wired = true;
    var act = function (ev) {
      // The rows inside the card are role=button too; a click that started
      // on a row must keep opening that row's section instead of collapsing
      // the card. The same goes for the ✨ Triggers button in the head — it
      // opens its own popover, and collapsing the card under it would hide
      // the control the user just pressed.
      if (ev && ev.target && typeof ev.target.closest === 'function'
          && ev.target.closest('.td-insp-summary-row, .td-triggers-wrap, button')) return;
      tdToggleSummaryCard(card);
    };
    head.addEventListener('click', act);
    head.addEventListener('keydown', function (ev) {
      if (!ev || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      ev.preventDefault();
      act(ev);
    });
  }
  _tdApplySummaryCollapsed(card);
};

// Summary ROW key → the state field it answers for. The row names are the
// user-facing ones ('start', 'duration'), the state fields are the canonical
// ones ('startDate', 'durationDays'); the two disagreed once already.
var ROW_STATE_KEY = { start: 'startDate', duration: 'durationDays', forecast: 'forecastSource' };

/**
 * Paint the deploy bar's hint. Plain sentence while the count is all there is to
 * say; when fields are outstanding, each NAME in it is a button that takes the
 * user to that field (tdJumpToField) — so "1 of 5 required fields to go —
 * missing: activity" is a route to the activity grid instead of a diagnosis the
 * user has to hunt for (user request).
 *
 * The rendered TEXT is the sentence the hint always printed: the chips are
 * inline siblings inside it and the separators stay text, so the live region,
 * the EN/ES sentence and every reader of `textContent` see exactly what they
 * saw before. Only the missing names gained an interaction.
 *
 * Rebuilt only when the signature (sentence + localized template + field list)
 * changes. The hint refreshes on every form keystroke, and re-writing a live
 * region on each one makes a screen reader repeat the sentence over the field
 * being typed into.
 *
 * `missingTemplate` is the localized " — missing: {fields}" template, split on
 * its own placeholder so a locale that puts the list FIRST still renders in its
 * own word order (never concatenated English fragments).
 */
function _tdRenderStickyHint(canvasEl, hintEl, text, entries, missingTemplate) {
  if (!hintEl) return;
  var list = entries || [];
  var keys = [];
  for (var k = 0; k < list.length; k++) keys.push(list[k].field);
  var sig = text + '|' + (missingTemplate || '') + '|' + keys.join(',');
  if (hintEl.__tdHintSig === sig) return;
  hintEl.__tdHintSig = sig;

  // Rebuild from scratch: the hint is a live region, and a chip left behind for
  // a field that is no longer missing is a button pointing nowhere.
  while (hintEl.firstChild) hintEl.removeChild(hintEl.firstChild);
  var addText = function (s) {
    if (!s) return;
    var span = document.createElement('span');
    span.textContent = s;
    hintEl.appendChild(span);
  };
  var parts = missingTemplate ? String(missingTemplate).split('{fields}') : [''];
  addText(text + parts[0]);
  for (var i = 0; i < list.length; i++) {
    if (i > 0) addText(', ');
    (function (entry) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'td-sticky-missing';
      chip.setAttribute('data-field', entry.field);
      // The name the user sees is the single word beside the count, so the
      // accessible name says what the button DOES (and contains that word:
      // "Go to activity"), rather than repeating the bare field name.
      chip.setAttribute('aria-label',
        tdI18nFmt('designer.sticky.goToField', 'Go to {field}', { field: entry.label }));
      chip.textContent = entry.label;
      chip.addEventListener('click', function () {
        tdJumpToField(canvasEl, entry.field);
      });
      hintEl.appendChild(chip);
    })(list[i]);
  }
  addText(parts.slice(1).join(''));
}

globalThis.tdRefreshTripSummary = function tdRefreshTripSummary(rootEl, state) {
  if (!rootEl || !state) return;
  // The rows' completeness comes from the SAME rule as the counter and the
  // section badges (tdFieldFilled, required.mjs) — a row that says complete
  // while the counter does not count it is one fact with two owners.
  var filled = {
    origin: tdFieldFilled(state, 'origin'),
    destination: tdFieldFilled(state, 'destination'),
    activity: tdFieldFilled(state, 'activity'),
    crew: tdFieldFilled(state, 'crew'),
    startDate: tdFieldFilled(state, 'startDate'),
    durationDays: tdFieldFilled(state, 'durationDays'),
    forecastSource: !!state.forecastSource,
  };
  function fmtTripName() {
    return state.tripName || '';
  }

  function fmtActivity() {
    if (!filled.activity) return '';
    var label;
    if (state.activity === 'custom') {
      var cn = (state.customActivityName || '').trim();
      label = cn || tdResolveBadgeText('designer.what.customActivity', 'Custom activity');
    } else if (typeof tdActivityLabelI18n === 'function') {
      label = tdActivityLabelI18n(state.activity);
    } else {
      label = state.activity.charAt(0).toUpperCase() + state.activity.slice(1);
    }
    return label;
  }
  function fmtActivityHtml() {
    if (!filled.activity) return '';
    var label = fmtActivity();
    var intKey = (typeof tdIntensityFor === 'function') ? tdIntensityFor(state) : (state && state.intensity);
    var intLabel = (typeof tdIntensityLabel === 'function') ? tdIntensityLabel(intKey) : (intKey || '');
    var intIcon = (typeof tdIntensityIconSvg === 'function') ? tdIntensityIconSvg(intKey) : '';
    var escHtml = (typeof tdEscapeHtml === 'function') ? tdEscapeHtml : function (s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };
    return escHtml(label) + (intLabel ? ' <span class="td-sum-sep" aria-hidden="true">·</span> ' + intIcon + '<span class="td-sum-intensity">' + escHtml(intLabel) + '</span>' : '');
  }
  function fmtDuration() {
    if (!filled.durationDays) return '';
    var days = state.durationDays;
    // The trip's SHAPE rides along: an overnight plan stores only its length
    // (the distance to tomorrow's sunrise), so without `durationSource` this
    // row read "14h · Quick Trip" for a night out (user report).
    //
    // The length is the ONE trip-length vocabulary (tdFormatDuration → hours
    // below a day, whole days above it) — this row printed the raw stored
    // fraction, so an overnight whose sunrise landed 25h out read
    // "1.06d · 🌙 Overnight" (user request: "do not say 1.06d … we need a
    // better format") — and it is dropped when the type label already COUNTS
    // the trip ('Day Trip', '2-Day Trip'), so the row never says the length
    // twice.
    var info = tdDurationTypeInfo(days, state.durationSource);
    var length = tdFormatDuration(days);
    // The plan's SHAPE rides this row too (user request 2026-11-17): a round
    // trip's length is a there-and-back length, and the row read exactly like a
    // one-way plan's. Same key the Where shape chip uses, so the three surfaces
    // cannot disagree about the shape.
    var roundTail = state.roundTrip
      ? tdResolveBadgeText('designer.where.shape.roundTrip', 'Round trip')
      : '';
    var withShape = function (label) {
      return (roundTail && label) ? label + ' · ' + roundTail : label;
    };
    if (info.statesLength) return withShape(info.label);
    return withShape(length ? (length + ' · ' + info.label) : info.label);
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
  function fmtElevation() {
    if (typeof tdTripAscentLabel !== 'function') return '';
    var s = state.ascent;
    // The pill prefers a user-set 0 m answer over the calc/unevaluated state
    // ('No elevation set' on a trip that has no distance to derive), so a trip
    // that explicitly said '0 m gain' clears its own row too.
    //
    // The label is asked for through the SAME one-argument contract as every
    // other caller (tdTripAscentLabel reads `state.ascent`) — passing the raw
    // number left `state.ascent` undefined, so the row reported nothing for a
    // trip whose pill was showing a real gain.
    //
    // An unreadable ascent states NOTHING here rather than naming the field:
    // the row is `optional: true`, and the renderer already turns an empty value
    // into 'Optional' — the same thing the distance row beside it says. Naming
    // itself in the status column would print 'Elevation gain' twice on one row.
    if (typeof s !== 'number' || !isFinite(s)) return '';
    return tdTripAscentLabel({ ascent: s });
  }
  // Field list — order matches the SUMMARY_TEMPLATE rows so the row order
  // on both surfaces is identical. Filter out fields whose plugin is
  // disabled so hidden sections don't count as incomplete.
  var hiddenFields = [];
  if (!tdIsPluginEnabled('adventureTeam')) hiddenFields.push('crew');
  function fmtDistance() {
    // The trip’s OWN distance, through the ONE resolver (form.mjs
    // tdTripDistanceLabel) that the Details pill also reads: this row used to
    // re-parse the origin/destination coordinates itself, so the row and the
    // pill were two implementations of one answer.
    return (typeof tdTripDistanceLabel === 'function')
      ? tdTripDistanceLabel(state) : '';
  }
  var fields = [
    // Canonical origin label (user request): raw coords never appear —
    // the user's own home start point reads "My Location".
    { key: 'origin',      val: tdOriginLabel(state), optional: false },
    { key: 'destination', val: state.destination || '',            optional: true  },
    { key: 'tripName',    val: state.tripName || '',               optional: true  },
    { key: 'distance',    val: fmtDistance(),                      optional: true  },
    // An activity that does not satisfy the ONE filled rule (an unnamed custom
    // activity) states nothing here either — otherwise the row would print the
    // generic label of an answer the counter and the section badge do not
    // accept, which is how the badge/counter disagreement read to the user.
    { key: 'activity',    val: filled.activity ? fmtActivity() : '', optional: false },
    { key: 'crew',        val: state.crew
                             ? (state.crew.charAt(0).toUpperCase() + state.crew.slice(1))
                             : '',                                  optional: false },
    { key: 'start',       val: fmtStart(),                         optional: false, past: tdWhenStartIsPast(state) },
    { key: 'duration',    val: fmtDuration(),                      optional: false },
    { key: 'elevation',   val: fmtElevation(),                     optional: true  },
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
      // The graded rule owns every field it covers; only the summary's own
      // extras (trip name, distance) fall back to "has a value". A row's key is
      // the ROW's name, not always the state key it reads (start ⇄ startDate,
      // duration ⇄ durationDays, forecast ⇄ forecastSource), so the row → state
      // mapping is explicit rather than assumed.
      var stateKey = ROW_STATE_KEY[field.key] || field.key;
      var isComplete = Object.prototype.hasOwnProperty.call(filled, stateKey)
        ? filled[stateKey] : !!field.val;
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
      el.innerHTML = tdResolveBadgeText('designer.insp.pastBadge', '\u23F0 In the past') + ' <button type="button" class="td-when-fix-btn" id="td-when-fix-past" title="' + tdEscapeHtml(tdResolveBadgeText('designer.insp.pastFixTitle', 'Set start to now')) + '">' + tdResolveBadgeText('designer.insp.pastFixBtn', 'Fix') + '</button>';
      continue;
    }
    if (field.optional && !text) text = tdResolveBadgeText('designer.insp.summary.optional', 'Optional');
    else if (!text)             text = tdResolveBadgeText('designer.insp.summary.pending',  'Pending');
    // Activity row — include intensity stroke SVG and spaced label (e.g. "Very High").
    if (field.key === 'activity' && filled.activity) {
      el.innerHTML = fmtActivityHtml();
      continue;
    }
    // Activity row — include intensity stroke SVG and spaced label (e.g. "Very High").
    if (field.key === 'activity' && filled.activity) {
      el.innerHTML = fmtActivityHtml();
      continue;
    }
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
  // The count of required fields has ONE home: the completion ring beside the
  // deploy CTA, which is sticky and on screen whatever the form is doing. The
  // rows below state WHICH fields are pending ("Activity — Pending"), which is
  // the question this card answers; repeating "4/5 required" in its header put
  // the same number on screen twice, beside a rail that scrolls away.
  var done = tdRequiredComplete(state);
  var totalReq = tdGetActiveRequiredFields().length;
  var allFilled = done >= totalReq;
  // A2 of the preset-first flow: the whole summary card gets the green
  // border + ✓ check treatment once every required field is set. Also
  // toggled synchronously from tdRefreshCompletion for the canvas-side
  // card; this covers whichever root is refreshed (canvas or inspector).
  var summaryCard = rootEl.querySelector('.td-summary-card');
  if (summaryCard && summaryCard.classList) summaryCard.classList.toggle('td-summary-complete', allFilled);
  // Collapse toggle + remembered state (own function so the wiring, the
  // persistence read and the paint stay in one place).
  if (typeof tdWireSummaryCardToggle === 'function') tdWireSummaryCardToggle(rootEl);
  // ✨ Triggers button in the card head (triggers.mjs). Wiring only — the
  // rows are built on OPEN from the live state, so a refresh never pays for
  // the risk derivation this card does not display.
  if (typeof tdWireTriggers === 'function') tdWireTriggers(rootEl);
  // The Details section's 📏 pill is painted HERE, in the same pass that just
  // painted the Distance row above (user report: entering a start + an end point
  // filled the summary row with the right distance while the pill still read
  // "No distance set" — only the distance-picker, preset and draft paths ever
  // refreshed the pill, so a plain chain edit moved one surface and not the
  // other). Both read the ONE rule (tdTripDistanceLabel), and now ONE pass
  // writes both, so they cannot quote different kilometres for one trip.
  if (typeof tdRefreshDetailPillLabels === 'function') tdRefreshDetailPillLabels(rootEl);
};

globalThis.tdMarkPreviewTappable = function tdMarkPreviewTappable(mapContainer, lat, lon, destCoords) {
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
  mapContainer.setAttribute('aria-label', tdResolveBadgeText('designer.insp.map.fullscreen', 'Open map fullscreen'));
};

// ── Full-modal lunar forecast (user report 2026-09) ─────────────────────
// The "Open lunar forecast" button opens the LunarPhaseFull widget in a
// FULL MODAL view — not the right inspector panel (the modal gives the
// phase hero + 7-night calendar the room they need). PitchGuide-style
// fixed overlay: role=dialog + aria-modal, header title + close button,
// scrollable body mounting the widget, Escape to close, focus restore to
// the trigger. Reused by the designer env card and the briefing
// ConditionsPreview (same tdRefreshEnvironmentPreview wiring).
var _tdLunarModalEl = null;
var _tdLunarModalTrigger = null;

function _tdLunarModalKeyHandler(e) {
  if (e && e.key === 'Escape') {
    if (e.stopPropagation) e.stopPropagation();
    tdCloseLunarFullModal();
  }
}

function _tdMountLunarFullWidget(bodyEl, props) {
  try {
    var _wr = (typeof window !== 'undefined') ? window.WidgetRegistry : null;
    var _fw = (_wr && typeof _wr.get === 'function') ? _wr.get('LunarPhaseFull') : null;
    if (_fw && typeof _fw.mount === 'function') {
      _fw.mount(bodyEl, props || {});
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.mountLunarPhaseFull === 'function') {
      window.mountLunarPhaseFull(bodyEl, props || {});
      return true;
    }
  } catch (_) { /* best-effort */ }
  return false;
}

globalThis.tdOpenWindDetailModal = function tdOpenWindDetailModal(detail) {
  if (!detail || typeof detail !== 'object') return false;
  var t = function (key, fallback) {
    if (typeof tdI18nText === 'function') return tdI18nText(key, fallback);
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') return window.globalT(key) || fallback || key;
    return fallback || key;
  };
  var esc = function (s) {
    if (typeof tdEscapeHtml === 'function') return tdEscapeHtml(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var fmt = function (key, fallback, vars) {
    if (typeof tdI18nFmt === 'function') return tdI18nFmt(key, fallback, vars);
    var out = String(fallback || key);
    if (vars && typeof vars === 'object') {
      Object.keys(vars).forEach(function (k) { out = out.split('{' + k + '}').join(String(vars[k])); });
    }
    return out;
  };
  var dirs = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
  var dirName = function (deg) {
    if (deg == null || !isFinite(Number(deg))) return '';
    var idx = Math.round((((Number(deg) % 360) + 360) % 360) / 22.5) % 16;
    return dirs[idx];
  };
  var hasData = !!detail.hasData;
  var speed = (typeof detail.speed === 'number' && isFinite(detail.speed)) ? Math.round(detail.speed) : null;
  var gust = (typeof detail.gust === 'number' && isFinite(detail.gust)) ? Math.round(detail.gust) : null;
  var deg = (typeof detail.windDeg === 'number' && isFinite(detail.windDeg)) ? Math.round(((detail.windDeg % 360) + 360) % 360) : null;
  var dir = deg != null ? dirName(deg) : '';
  var scopeLabel = detail.scopeLabel ? String(detail.scopeLabel) : '';

  var title = t('designer.env.windDetails', 'Wind details');
  var speedLabel = t('designer.env.windSpeed', 'Wind speed');
  var gustLabel = t('designer.env.windGustLabel', 'Gusts');
  var gustShort = t('designer.env.windGustShort', 'G');
  var dirLabel = t('designer.env.windDirection', 'Direction');
  var hourlyLabel = t('designer.env.windHourly', 'Hourly wind');
  var noHourly = t('designer.env.windNoHourly', 'Hourly wind data is not available for this view.');
  var noData = t('designer.env.windNoData', 'Wind data is not available yet.');

  var body = '<div class="td-wind-modal-body">';
  if (!hasData) {
    body += '<div style="padding:18px;border-radius:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(148,163,184,0.12);color:var(--text-secondary,#94a3b8);font:600 13px/1.5 Inter,sans-serif;">' + esc(noData) + '</div>';
  } else {
    var arrowDeg = deg != null ? deg : 0;
    var degTxt = deg != null ? (deg + '°') : '—';
    var dirTxt = dir ? (dir + ' · ' + degTxt) : degTxt;
    var speedTxt = speed != null ? (speed + ' <small>km/h</small>') : '—';
    var gustTxt = gust != null ? (gust + ' <small>km/h</small>') : '—';
    body += '<div class="td-wind-hero">';
    body += '<div class="td-wind-compass" aria-hidden="true">';
    body += '<span class="td-wind-compass-dir n">N</span><span class="td-wind-compass-dir e">E</span><span class="td-wind-compass-dir s">S</span><span class="td-wind-compass-dir w">W</span>';
    body += '<span class="td-wind-compass-arrow" style="transform:rotate(' + arrowDeg + 'deg);' + (deg == null ? 'opacity:.25;' : '') + '"></span>';
    body += '<span class="td-wind-compass-center"></span>';
    body += '<span class="td-wind-compass-deg">' + esc(dirTxt) + '</span>';
    body += '</div>';
    body += '<div class="td-wind-stats">';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(speedLabel) + '</div><div class="td-wind-stat-val">' + speedTxt + '</div></div>';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(gustLabel) + '</div><div class="td-wind-stat-val">' + gustTxt + '</div></div>';
    body += '<div class="td-wind-stat" style="grid-column:1/-1;"><div class="td-wind-stat-lbl">' + esc(dirLabel) + '</div><div class="td-wind-stat-val" style="font-size:16px;">' + esc(dir ? (dir + ' (' + degTxt + ')') : degTxt) + (scopeLabel ? ' <small>' + esc(scopeLabel) + '</small>' : '') + '</div></div>';
    body += '</div>';
    body += '</div>';

    var hourly = Array.isArray(detail.hourly) ? detail.hourly : [];
    body += '<div class="td-wind-hourly">';
    body += '<div class="td-wind-hourly-title">' + esc(hourlyLabel) + '</div>';
    if (!hourly.length) {
      body += '<div style="padding:12px 14px;border-radius:12px;background:rgba(255,255,255,0.02);border:1px solid rgba(148,163,184,0.1);color:var(--text-tertiary,#64748b);font:600 12px/1.4 Inter,sans-serif;">' + esc(noHourly) + '</div>';
    } else {
      var maxW = 0;
      for (var i = 0; i < hourly.length; i++) {
        var hw = Number(hourly[i].wind);
        var hg = Number(hourly[i].gust);
        if (isFinite(hw) && hw > maxW) maxW = hw;
        if (isFinite(hg) && hg > maxW) maxW = hg;
      }
      if (maxW <= 0) maxW = 1;
      body += '<div class="td-wind-hourly-list">';
      for (var j = 0; j < hourly.length; j++) {
        var h = hourly[j] || {};
        var hw2 = (typeof h.wind === 'number' && isFinite(h.wind)) ? Math.round(h.wind) : null;
        var hg2 = (typeof h.gust === 'number' && isFinite(h.gust)) ? Math.round(h.gust) : null;
        var hd = (typeof h.windDeg === 'number' && isFinite(h.windDeg)) ? Math.round(((h.windDeg % 360) + 360) % 360) : null;
        var hdir = hd != null ? dirName(hd) : '';
        var barW = hw2 != null ? Math.max(4, Math.round((hw2 / maxW) * 100)) : 0;
        var label = h.label ? String(h.label) : '';
        body += '<div class="td-wind-hour-row">';
        body += '<span class="td-wind-hour-time">' + esc(label) + '</span>';
        body += '<span class="td-wind-hour-bar"><i style="width:' + barW + '%"></i></span>';
        body += '<span class="td-wind-hour-speed">' + (hw2 != null ? esc(hw2 + ' km/h') : '—') + (hg2 != null ? ' <span style="color:var(--text-tertiary,#64748b);font-size:11px;">' + esc(gustShort) + esc(String(hg2)) + '</span>' : '') + '</span>';
        body += '<span class="td-wind-hour-dir">' + esc(hdir || (hd != null ? hd + '°' : '')) + '</span>';
        body += '</div>';
      }
      body += '</div>';
    }
    body += '</div>';
  }
  body += '</div>';

  try {
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      window.globalShowSharedModal({ id: 'td-wind-detail-modal', title: title, bodyHtml: body });
      return true;
    }
  } catch (_) {}
  return false;
};

globalThis.tdOpenRainDetailModal = function tdOpenRainDetailModal(detail) {
  if (!detail || typeof detail !== 'object') return false;
  var t = function (key, fallback) {
    if (typeof tdI18nText === 'function') return tdI18nText(key, fallback);
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') return window.globalT(key) || fallback || key;
    return fallback || key;
  };
  var esc = function (s) {
    if (typeof tdEscapeHtml === 'function') return tdEscapeHtml(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var hasData = !!detail.hasData;
  var chance = (typeof detail.chance === 'number' && isFinite(detail.chance)) ? Math.round(detail.chance) : null;
  var chanceTxt = detail.chanceTxt ? String(detail.chanceTxt) : (chance != null ? chance + '%' : '—');
  var amount = (typeof detail.precipMm === 'number' && isFinite(detail.precipMm) && detail.precipMm > 0) ? detail.precipMm : null;
  var amountTxt = amount != null ? (amount >= 10 ? String(Math.round(amount)) : String(Math.round(amount * 10) / 10)) + ' mm' : '—';
  var scopeLabel = detail.scopeLabel ? String(detail.scopeLabel) : '';

  var title = t('designer.env.rainDetails', 'Rain details');
  var chanceLabel = t('designer.env.rainChance', 'Chance of rain');
  var amountLabel = t('designer.env.rainAmount', 'Precipitation');
  var hourlyLabel = t('designer.env.rainHourly', 'Hourly precipitation');
  var noHourly = t('designer.env.rainNoHourly', 'Hourly precipitation data is not available for this view.');
  var noData = t('designer.env.rainNoData', 'Rain data is not available yet.');

  var body = '<div class="td-wind-modal-body">';
  if (!hasData) {
    body += '<div style="padding:18px;border-radius:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(148,163,184,0.12);color:var(--text-secondary,#94a3b8);font:600 13px/1.5 Inter,sans-serif;">' + esc(noData) + '</div>';
  } else {
    var pct = chance != null ? Math.max(0, Math.min(100, chance)) : 0;
    body += '<div class="td-rain-hero">';
    body += '<div class="td-rain-gauge" aria-hidden="true">';
    body += '<div class="td-rain-gauge-fill" style="height:' + pct + '%"></div>';
    body += '<div class="td-rain-gauge-icon"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17 15a4 4 0 0 0-.5-8 5.5 5.5 0 0 0-10.4 1.6A3.2 3.2 0 0 0 7 15h10z"></path><path d="M9 18.5v1.5"></path><path d="M13 18.5v1.5"></path><path d="M17 18.5v1.5"></path></svg></div>';
    body += '<div class="td-rain-gauge-pct">' + esc(chanceTxt) + '</div>';
    body += '</div>';
    body += '<div class="td-wind-stats">';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(chanceLabel) + '</div><div class="td-wind-stat-val">' + esc(chanceTxt) + '</div></div>';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(amountLabel) + '</div><div class="td-wind-stat-val">' + esc(amountTxt) + '</div></div>';
    if (scopeLabel) {
      body += '<div class="td-wind-stat" style="grid-column:1/-1;"><div class="td-wind-stat-lbl">' + esc(t('designer.env.day.all', 'Trip')) + '</div><div class="td-wind-stat-val" style="font-size:14px;">' + esc(scopeLabel) + '</div></div>';
    }
    body += '</div>';
    body += '</div>';

    var hourly = Array.isArray(detail.hourly) ? detail.hourly : [];
    body += '<div class="td-wind-hourly">';
    body += '<div class="td-wind-hourly-title">' + esc(hourlyLabel) + '</div>';
    if (!hourly.length) {
      body += '<div style="padding:12px 14px;border-radius:12px;background:rgba(255,255,255,0.02);border:1px solid rgba(148,163,184,0.1);color:var(--text-tertiary,#64748b);font:600 12px/1.4 Inter,sans-serif;">' + esc(noHourly) + '</div>';
    } else {
      body += '<div class="td-wind-hourly-list">';
      for (var j = 0; j < hourly.length; j++) {
        var h = hourly[j] || {};
        var hr = (typeof h.rain === 'number' && isFinite(h.rain)) ? Math.round(h.rain) : null;
        var hm = (typeof h.precipMm === 'number' && isFinite(h.precipMm) && h.precipMm > 0) ? h.precipMm : null;
        var barW = hr != null ? Math.max(4, Math.round((Math.max(0, Math.min(100, hr)) / 100) * 100)) : 0;
        var label = h.label ? String(h.label) : '';
        var mmTxt = hm != null ? (hm >= 10 ? String(Math.round(hm)) : String(Math.round(hm * 10) / 10)) + ' mm' : '';
        body += '<div class="td-wind-hour-row">';
        body += '<span class="td-wind-hour-time">' + esc(label) + '</span>';
        body += '<span class="td-wind-hour-bar"><i style="width:' + barW + '%;background:linear-gradient(90deg,#60a5fa,#38bdf8);"></i></span>';
        body += '<span class="td-wind-hour-speed">' + (hr != null ? esc(hr + '%') : '—') + '</span>';
        body += '<span class="td-wind-hour-dir">' + (mmTxt ? '<span style="color:#93c5fd;">' + esc(mmTxt) + '</span>' : '') + '</span>';
        body += '</div>';
      }
      body += '</div>';
    }
    body += '</div>';
  }
  body += '</div>';

  try {
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      window.globalShowSharedModal({ id: 'td-rain-detail-modal', title: title, bodyHtml: body });
      return true;
    }
  } catch (_) {}
  return false;
};

globalThis.tdOpenConditionsDetailModal = function tdOpenConditionsDetailModal(detail) {
  if (!detail || typeof detail !== 'object') return false;
  var t = function (key, fallback) {
    if (typeof tdI18nText === 'function') return tdI18nText(key, fallback);
    if (typeof window !== 'undefined' && typeof window.globalT === 'function') return window.globalT(key) || fallback || key;
    return fallback || key;
  };
  var esc = function (s) {
    if (typeof tdEscapeHtml === 'function') return tdEscapeHtml(s);
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };
  var hasData = !!detail.hasData;
  var title = t('designer.env.conditionsDetails', 'Conditions details');
  var noData = t('designer.env.conditionsNoData', 'Conditions data is not available yet.');
  var body = '<div class="td-wind-modal-body">';
  if (!hasData) {
    body += '<div style="padding:18px;border-radius:14px;background:rgba(255,255,255,0.03);border:1px solid rgba(148,163,184,0.12);color:var(--text-secondary,#94a3b8);font:600 13px/1.5 Inter,sans-serif;">' + esc(noData) + '</div>';
  } else {
    var temp = (typeof detail.temp === 'number' && isFinite(detail.temp)) ? Math.round(detail.temp) : null;
    var feel = (typeof detail.feel === 'number' && isFinite(detail.feel)) ? Math.round(detail.feel) : null;
    var realFeel = (typeof detail.realFeel === 'number' && isFinite(detail.realFeel)) ? Math.round(detail.realFeel) : null;
    var cond = detail.condition ? String(detail.condition) : '';
    var hum = (typeof detail.humidity === 'number' && isFinite(detail.humidity)) ? Math.round(detail.humidity) : null;
    var clouds = (typeof detail.clouds === 'number' && isFinite(detail.clouds)) ? Math.round(detail.clouds) : null;
    var uvi = (typeof detail.uvi === 'number' && isFinite(detail.uvi)) ? (Math.round(detail.uvi * 10) / 10) : null;
    var wind = (typeof detail.wind === 'number' && isFinite(detail.wind)) ? Math.round(detail.wind) : null;
    var gust = (typeof detail.gust === 'number' && isFinite(detail.gust)) ? Math.round(detail.gust) : null;
    var rainProb = (typeof detail.rainProb === 'number' && isFinite(detail.rainProb)) ? Math.round(detail.rainProb) : null;
    var precipMm = (typeof detail.precipMm === 'number' && isFinite(detail.precipMm) && detail.precipMm > 0) ? detail.precipMm : null;
    var scopeLabel = detail.scopeLabel ? String(detail.scopeLabel) : '';

    var tempTxt = temp != null ? (temp + '°C') : '—';
    var feelLabel = t('designer.env.feel', 'feels like');
    var realFeelLabel = t('widget.forecastFull.active', 'Real feel');
    var airLabel = t('designer.env.conditionsAirTemp', 'Air temperature');
    var humLabel = t('designer.env.humidity', 'Humidity');
    var cloudsLabel = t('designer.env.clouds', 'Clouds');
    var uvLabel = t('designer.env.uvi', 'UV index');
    var windLabel = t('designer.env.wind', 'Wind');
    var rainLabel = t('designer.env.rain', 'Rain');

    body += '<div class="td-cond-hero">';
    body += '<div class="td-cond-hero-main">';
    body += '<div class="td-cond-hero-temp">' + esc(tempTxt) + '</div>';
    if (cond) body += '<div class="td-cond-hero-cond">' + esc(cond) + '</div>';
    if (scopeLabel) body += '<div class="td-cond-hero-scope">' + esc(scopeLabel) + '</div>';
    body += '</div>';
    body += '<div class="td-cond-hero-feels">';
    if (realFeel != null) body += '<div class="td-cond-feel-chip td-cond-feel-chip--real"><span class="td-cond-feel-lbl">' + esc(realFeelLabel) + '</span><span class="td-cond-feel-val">' + esc(realFeel + '°C') + '</span></div>';
    if (feel != null) body += '<div class="td-cond-feel-chip"><span class="td-cond-feel-lbl">' + esc(feelLabel) + '</span><span class="td-cond-feel-val">' + esc(feel + '°C') + '</span></div>';
    body += '</div>';
    body += '</div>';

    body += '<div class="td-wind-stats">';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(airLabel) + '</div><div class="td-wind-stat-val">' + esc(tempTxt) + '</div></div>';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(humLabel) + '</div><div class="td-wind-stat-val">' + (hum != null ? esc(hum + '%') : '—') + '</div></div>';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(cloudsLabel) + '</div><div class="td-wind-stat-val">' + (clouds != null ? esc(clouds + '%') : '—') + '</div></div>';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(uvLabel) + '</div><div class="td-wind-stat-val">' + (uvi != null ? esc(String(uvi)) : '—') + '</div></div>';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(windLabel) + '</div><div class="td-wind-stat-val">' + (wind != null ? esc(wind + ' km/h') : '—') + (gust != null ? ' <small>G' + esc(String(gust)) + '</small>' : '') + '</div></div>';
    var rainTxt = rainProb != null ? (rainProb + '%') : '—';
    if (precipMm != null) rainTxt += ' · ' + (precipMm >= 10 ? String(Math.round(precipMm)) : String(Math.round(precipMm * 10) / 10)) + ' mm';
    body += '<div class="td-wind-stat"><div class="td-wind-stat-lbl">' + esc(rainLabel) + '</div><div class="td-wind-stat-val" style="font-size:16px;">' + esc(rainTxt) + '</div></div>';
    body += '</div>';
  }
  body += '</div>';

  try {
    if (typeof window !== 'undefined' && typeof window.globalShowSharedModal === 'function') {
      window.globalShowSharedModal({ id: 'td-conditions-detail-modal', title: title, bodyHtml: body });
      return true;
    }
  } catch (_) {}
  return false;
};

globalThis.tdCloseLunarFullModal = function tdCloseLunarFullModal() {
  if (!_tdLunarModalEl) return false;
  try {
    if (_tdLunarModalEl.parentNode && typeof _tdLunarModalEl.parentNode.removeChild === 'function') {
      _tdLunarModalEl.parentNode.removeChild(_tdLunarModalEl);
    }
  } catch (_) {}
  _tdLunarModalEl = null;
  try {
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('keydown', _tdLunarModalKeyHandler);
    }
  } catch (_) {}
  // Focus restore to the trigger button.
  if (_tdLunarModalTrigger && typeof _tdLunarModalTrigger.focus === 'function') {
    try { _tdLunarModalTrigger.focus(); } catch (_) {}
  }
  _tdLunarModalTrigger = null;
  return true;
};

globalThis.tdOpenLunarFullModal = function tdOpenLunarFullModal() {
  if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return false;
  if (_tdLunarModalEl) return true; // already open — never stack a second
  var title = tdResolveBadgeText('designer.env.lunar.open', 'Open lunar forecast');
  var closeAria = tdResolveBadgeText('designer.env.lunar.closeAria', 'Close lunar forecast');
  var ov = document.createElement('div');
  ov.className = 'td-lunar-modal';
  ov.setAttribute('role', 'dialog');
  ov.setAttribute('aria-modal', 'true');
  ov.setAttribute('aria-label', title);
  ov.innerHTML =
    '<div class="td-lunar-modal-head">' +
      '<div class="td-lunar-modal-title"><span class="td-lunar-modal-ico" aria-hidden="true">\uD83C\uDF19</span> ' + tdEscapeHtml(title) + '</div>' +
      '<button type="button" class="td-lunar-modal-close" data-td-lunar-close aria-label="' + tdEscapeHtml(closeAria) + '">\u2715</button>' +
    '</div>' +
    '<div class="td-lunar-modal-body" data-td-lunar-body></div>';
  try { document.body.appendChild(ov); } catch (_) { return false; }
  _tdLunarModalEl = ov;
  _tdLunarModalTrigger = (typeof document.activeElement !== 'undefined' && document.activeElement) ? document.activeElement : null;
  var bodyEl = ov.querySelector ? ov.querySelector('[data-td-lunar-body]') : null;
  if (!_tdMountLunarFullWidget(bodyEl, { designingContext: true })) {
    // Widget unavailable — no dead modal: close immediately and report
    // failure so the caller falls back to the rail panel.
    tdCloseLunarFullModal();
    return false;
  }
  var closeBtn = ov.querySelector ? ov.querySelector('[data-td-lunar-close]') : null;
  if (closeBtn && typeof closeBtn.addEventListener === 'function') {
    closeBtn.addEventListener('click', function (e) {
      if (e && e.stopPropagation) e.stopPropagation();
      tdCloseLunarFullModal();
    });
  }
  if (typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', _tdLunarModalKeyHandler);
  }
  return true;
};
