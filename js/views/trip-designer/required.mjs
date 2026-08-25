/* required.mjs — TripDesigner helpers (split from misc.mjs).
 * Functions attach to globalThis; shared state lives in ./state.mjs.
 */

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
};;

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
};;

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
};;

globalThis.tdAllRequiredComplete = function tdAllRequiredComplete(state) {
  return tdRequiredComplete(state) === tdGetActiveRequiredFields().length;
};;
