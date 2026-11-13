/* what.mjs — TripDesigner helper functions (decomposed from monolith).
 * Shared state lives in ./state.mjs (globalThis). Functions are attached to
 * globalThis so bare calls resolve in real ES modules.
 */
globalThis.tdUpdateActivityOpportunityPreview = function tdUpdateActivityOpportunityPreview() {
  // Opportunity preview banner removed from Trip Designer UI (no-op).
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
    // Tapping/clicking an already-selected activity clears it (section not set).
    // Arrow-key navigation (openDrawer === false) keeps selection-follows-focus.
    if (openDrawer && state.activity === a) {
      tdSyncActivityGrid(canvasEl, '');
      state.activity = '';
      state.intensity = '';
      // An explicit deselect is also the next plan's answer: forget the memory
      // rather than reopening the next trip on the activity just cleared.
      if (typeof tdPersistActivitySelection === 'function') tdPersistActivitySelection('', '');
      tdRefreshCompletion(canvasEl, state);
      tdScheduleInspectorRefresh(canvasEl);
      if (typeof tdRenderSuggestedPresets === 'function') tdRenderSuggestedPresets(canvasEl);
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
    // Remember the pick for the next FRESH plan (a preference, not trip
    // state — see tdAdoptPersistedActivity).
    if (typeof tdPersistActivitySelection === 'function') tdPersistActivitySelection(a, intensity);
    tdRefreshCompletion(canvasEl, state);
    tdScheduleInspectorRefresh(canvasEl);
    if (typeof tdRenderSuggestedPresets === 'function') tdRenderSuggestedPresets(canvasEl);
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

  // A FRESH plan offers the activity picked last session. A restored draft has
  // already written its own answer (so this is a no-op), which is why the
  // adoption only fills an empty state.
  if (!tdGetState().activity && typeof tdAdoptPersistedActivity === 'function') {
    tdAdoptPersistedActivity(canvasEl);
  }

  // Mount-time assertion of the group's tab stop: a restored draft has just
  // had its activity written to the grid (tdSyncActivityGrid → the checked
  // radio), and a fresh plan has nothing checked, so the first option keeps it.
  tdSyncActivityGrid(canvasEl, tdGetState().activity);

  // Wire right panel custom pack drawer save/cancel buttons
  tdWireCustomPackPanel(canvasEl);
};

