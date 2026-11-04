/* what.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdUpdateActivityOpportunityPreview = function tdUpdateActivityOpportunityPreview(canvasEl, state) {
  if (!canvasEl) return;
  var bannerEl = canvasEl.querySelector('#td-activity-opportunity');
  var badgeEl = canvasEl.querySelector('#td-activity-opp-badge');
  var textEl = canvasEl.querySelector('#td-activity-opp-text');
  if (!bannerEl || !badgeEl || !textEl) return;

  var engine = (typeof TripOpportunityEngine !== 'undefined')
    ? TripOpportunityEngine
    : (typeof window !== 'undefined' ? window.TripOpportunityEngine : null);

  if (!engine || typeof engine.getDesignerOpportunityPreview !== 'function') {
    bannerEl.hidden = true;
    return;
  }

  var s = state || (typeof tdGetState === 'function' ? tdGetState() : null);
  var wx = (typeof window !== 'undefined' && window.__tdLastWeatherData)
    ? window.__tdLastWeatherData
    : (typeof tdResolveDemoWeather === 'function' ? tdResolveDemoWeather() : null);

  var preview = engine.getDesignerOpportunityPreview(s, wx);
  if (!preview) {
    // "Nothing stands out today" is a VERDICT, so it may only be stated once
    // there was a reading to judge — a trip with no forecast yet has not been
    // checked, which is not the same claim (audit: the card had no empty state
    // at all, so a judged-clear window and an unjudged one looked identical —
    // both hidden).
    var judgeable = !!(wx && (typeof wx.temp === 'number'
      || (Array.isArray(wx.days) && wx.days.length)));
    if (!judgeable) {
      bannerEl.hidden = true;
      bannerEl.classList.remove('empty');
      return;
    }
    bannerEl.classList.remove('tactical');
    bannerEl.classList.add('empty');
    badgeEl.textContent = '';
    textEl.textContent = tdI18nText('designer.what.opp.empty', 'No standout window today');
    bannerEl.hidden = false;
    return;
  }

  bannerEl.classList.remove('empty');
  badgeEl.textContent = preview.badge || '';
  textEl.textContent = (preview.icon ? preview.icon + ' ' : '')
    + (preview.windowLabel ? '\uD83D\uDD57 ' + preview.windowLabel + ' — ' : '')
    + (preview.title || '') + (preview.sub ? ' — ' + preview.sub : '');
  if (preview.isTacticalShift) {
    bannerEl.classList.add('tactical');
  } else {
    bannerEl.classList.remove('tactical');
  }
  bannerEl.hidden = false;
};

globalThis.tdWireWhat = function tdWireWhat(canvasEl) {
  const activityOpts = canvasEl.querySelectorAll('#td-activity-grid .td-activity-opt');

  // ONE select path for the pointer and the keyboard: what a chip's click
  // does is what an arrow key landing on it does, because both call this.
  // `openDrawer` is the ONE difference between them (see the CUSTOM branch
  // below): a click may open the custom-activity drawer, arrowing past it may
  // not.
  const selectOpt = function (opt, openDrawer) {
    const a = opt.getAttribute('data-activity');
    const state = tdGetState();
    // CUSTOM is an activity only once it HAS a definition. Activating the ✏️
    // option opens the drawer and leaves the trip alone until it SAVES
    // (tdApplyCustomActivity owns that write), so cancelling the drawer is a
    // true cancel: nothing selected, nothing pending, the section still
    // incomplete. Marking it selected first is how a cancelled drawer left a
    // phantom `activity: 'custom'` with no name — a value the deploy gate
    // rejects while the chip (and, before, the badge) claimed the What
    // section was set. A SAVED definition is a real answer, so tapping the tile
    // selects it — and does NOT open the drawer: editing is the pencil's own
    // control (a sibling button, see .td-activity-slot), so a tap meant to
    // pick the activity never lands the user in a form they did not ask for.
    const isCustom = a === 'custom';
    const hasDefinition = !!(state.customActivityName || '').trim();
    if (isCustom && !hasDefinition) {
      // Nothing is selected here, so the group's tab stop follows FOCUS
      // instead of the checked radio (tdSyncActivityGrid's rule) — this is the
      // one state where the two differ. Arrowing across the grid must not open
      // a drawer: it takes focus into itself (the name input, 100ms later), so
      // the arrow walk would be over. Enter/Space on the parked option is the
      // deliberate way in, and a click is a deliberate way in too.
      tdSetActivityTabStop(canvasEl, opt);
      if (openDrawer) tdOpenCustomPackPanel(canvasEl);
      tdRefreshCompletion(canvasEl, state);
      tdScheduleInspectorRefresh(canvasEl);
      return;
    }
    // aria-checked + the roving tab stop, through the ONE seam (a stale
    // aria-checked is invisible to a screen reader while the trip has moved on).
    tdSyncActivityGrid(canvasEl, a);
    const intensity = isCustom
      ? (state.customIntensity || 'mod')
      : tdIntensityFor(a);
    state.activity = a;
    state.intensity = intensity;
    tdRefreshCompletion(canvasEl, state);
    tdScheduleInspectorRefresh(canvasEl);
    tdUpdateActivityOpportunityPreview(canvasEl, state);
  };

  for (let i = 0; i < activityOpts.length; i++) {
    activityOpts[i].addEventListener('click', function () { selectOpt(activityOpts[i], true); });
  }

  // The ✏️ pencil edits the saved definition (user request: the pencil is the
  // edit control, the rest of the tile only selects). A real sibling <button>,
  // so it is its own tab stop and its own click target — a control nested in
  // the radio would be invalid markup and invisible to assistive tech.
  const customEdit = canvasEl.querySelector('#td-custom-activity-edit');
  if (customEdit && !customEdit.__tdCustomEditWired) {
    customEdit.__tdCustomEditWired = true;
    customEdit.addEventListener('click', function () {
      tdOpenCustomPackPanel(canvasEl);
    });
  }

  // Arrow keys inside the radiogroup (APG radios pattern): Left/Up and
  // Right/Down step to the previous/next option and Home/End jump to either
  // end. Selection follows focus — the option the arrow lands on IS the
  // activity — because the group is one tab stop (tdSyncActivityGrid) and
  // there is no other way to reach the four options the stop is not on.
  const activityGrid = canvasEl.querySelector('#td-activity-grid');
  if (activityGrid && !activityGrid.__tdActivityKeysWired) {
    activityGrid.__tdActivityKeysWired = true;
    activityGrid.addEventListener('keydown', function (e) {
      const key = e && e.key;
      if (key !== 'ArrowRight' && key !== 'ArrowDown' && key !== 'ArrowLeft'
          && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
      const len = activityOpts.length;
      if (!len) return;
      // Start from the option the event came from; if it came from the group
      // itself (nothing focused yet), from the checked radio, else the first.
      let from = -1;
      for (let i = 0; i < len; i++) {
        if (e.target && activityOpts[i] === e.target) { from = i; break; }
      }
      if (from === -1) {
        from = 0;
        for (let c = 0; c < len; c++) {
          if (activityOpts[c].getAttribute('aria-checked') === 'true') { from = c; break; }
        }
      }
      let to;
      if (key === 'Home') to = 0;
      else if (key === 'End') to = len - 1;
      else if (key === 'ArrowRight' || key === 'ArrowDown') to = (from + 1) % len;
      else to = (from - 1 + len) % len;
      if (e.preventDefault) e.preventDefault();
      const next = activityOpts[to];
      if (!next) return;
      // Enter/Space are NOT handled here: the option is a real <button>, so
      // the browser turns them into the click above (the drawer included).
      selectOpt(next, false);
      if (typeof next.focus === 'function') next.focus();
    });
  }

  // Mount-time assertion of the group's tab stop: a restored draft has just
  // had its activity written to the grid (tdSyncActivityGrid → the checked
  // radio), and a fresh plan has nothing checked, so the first option keeps it.
  tdSyncActivityGrid(canvasEl, tdGetState().activity);

  // Wire right panel custom pack drawer save/cancel buttons
  tdWireCustomPackPanel(canvasEl);

  tdUpdateActivityOpportunityPreview(canvasEl, tdGetState());

  if (typeof window !== 'undefined') {
    var onWeatherUpdate = function () {
      tdUpdateActivityOpportunityPreview(canvasEl, tdGetState());
    };
    window.addEventListener('td:weather-updated', onWeatherUpdate);
    window.addEventListener('weather:updated', onWeatherUpdate);
  }
};

