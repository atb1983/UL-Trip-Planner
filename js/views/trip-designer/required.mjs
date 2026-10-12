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

/**
 * "Is this trip field ANSWERED?" — the ONE rule, for every surface that
 * states it (section badges, the status strip, the Trip Summary rows and the
 * required-field counter). Reading it as `!!state[field]` in one place and as
 * the graded rule in another is how a section badge claimed `✓ Set` while the
 * counter below it still read `4/5 required`: an unnamed CUSTOM activity is
 * not an answer (the Active Trip briefing would show the generic "Custom
 * activity" label instead of the user's own name — graceful but lossy), and a
 * start date in the PAST is not one either (the Create CTA stays disabled
 * until the user picks a future start, and the save-time guard is defense in
 * depth). `durationDays` keeps its numeric floor for the same reason: the
 * designer defaults it to a fraction, so a truthy check would call a trip with
 * no real duration complete.
 */
globalThis.tdFieldFilled = function tdFieldFilled(state, field) {
  if (!state || !field) return false;
  var v = state[field];
  // "Is there a start?" has ONE owner: tdOriginLabel — the same resolver the
  // sticky gate, the Trip Summary's 📍 row and the hero chips read. Testing
  // `!!state.origin` alone called a NAME-shaped start (originName + coords,
  // the shape the home/GPS paths persist) unfilled, so the required-field
  // counter — and now the name list printed beside it — could demand a start
  // point the summary directly above it was already displaying.
  if (field === 'origin') return !!tdOriginLabel(state);
  if (field === 'durationDays') return typeof v === 'number' && v >= DURATION_MIN;
  if (field === 'startDate') return !!v && !tdWhenStartIsPast(state);
  if (field === 'activity' && v === 'custom') {
    return !!(state.customActivityName || '').trim();
  }
  return !!v;
};

/**
 * The DISPLAY NAME of one required field ("starting point", "start date", …).
 *
 * The `fields` table is local to this function on purpose: a module-level
 * table would be a new undocumented global, and the mapping is read a handful
 * of times per refresh (never in a loop over the form), so the literal costs
 * nothing. Every entry pairs the i18n key with its English literal, because
 * `tdResolveBadgeText` falls back to the literal when the bridge dict is
 * absent (sandbox / pre-i18n mount) — never to the raw key.
 */
globalThis.tdRequiredFieldLabel = function tdRequiredFieldLabel(field) {
  var fields = {
    origin:       { key: 'designer.req.field.origin',       en: 'starting point' },
    activity:     { key: 'designer.req.field.activity',     en: 'activity' },
    crew:         { key: 'designer.req.field.crew',         en: 'crew' },
    startDate:    { key: 'designer.req.field.startDate',    en: 'start date' },
    durationDays: { key: 'designer.req.field.durationDays', en: 'duration' }
  };
  var entry = fields[field];
  if (!entry) return '';
  return tdResolveBadgeText(entry.key, entry.en);
};

/**
 * The outstanding required fields as PAIRS — `{ field, label }` — so a surface
 * can NAME what is missing instead of only counting it (the deploy bar's hint:
 * "2 of 5 required fields to go — missing: activity, crew") AND take the user
 * to it (each name is a button that jumps to that field).
 *
 * Deliberately derived from the SAME pair the counter reads —
 * `tdGetActiveRequiredFields()` filtered by `tdFieldFilled()` — rather than
 * from `tdMissingRequiredFields()`. Those two answer "is it filled?" with
 * near-copies of the rule (flash.mjs vs this file), and a name list built from
 * the other copy could disagree with the number printed beside it (the exact
 * class of bug the required-field counter already suffered: a section badge
 * reading `✓ Set` under a counter reading `4/5`). One list in, one list out —
 * and the field key that names a chip is the same key that fills the row it
 * lands on.
 *
 * Deduped by LABEL: a missing start date AND duration are two fields in one
 * When section, and both are named (hiding one behind the section name would
 * disagree with the count in front of it). plugin-disabled fields (crew /
 * activity) are already gone from `tdGetActiveRequiredFields()`, so they can
 * never be named.
 */
globalThis.tdMissingRequiredFieldEntries = function tdMissingRequiredFieldEntries(state) {
  if (!state) return [];
  var out = [];
  var seen = {};
  var fields = tdGetActiveRequiredFields();
  for (var i = 0; i < fields.length; i++) {
    if (tdFieldFilled(state, fields[i])) continue;
    var label = tdRequiredFieldLabel(fields[i]);
    if (!label || seen[label]) continue;
    seen[label] = true;
    out.push({ field: fields[i], label: label });
  }
  return out;
};

/** The labels alone — the projection surfaces that only print the names read. */
globalThis.tdMissingRequiredFieldLabels = function tdMissingRequiredFieldLabels(state) {
  return tdMissingRequiredFieldEntries(state).map(function (e) { return e.label; });
};

globalThis.tdRequiredComplete = function tdRequiredComplete(state) {
  if (!state) return 0;
  let n = 0;
  for (const f of tdGetActiveRequiredFields()) {
    if (tdFieldFilled(state, f)) n++;
  }
  return n;
};;

globalThis.tdAllRequiredComplete = function tdAllRequiredComplete(state) {
  return tdRequiredComplete(state) === tdGetActiveRequiredFields().length;
};

/**
 * Is a PAST START DATE the ONLY thing standing between this trip and complete?
 *
 * `tdFieldFilled` answers false for a past startDate on purpose — a trip cannot
 * start in the past, so it must not count toward "ready". But that made the
 * CREATE TRIP button `disabled`, and a disabled button is SILENT: the click
 * handler never runs, so the explanatory toast in `createHandler` — which says
 * exactly the right thing — was unreachable for the one case it was written for.
 * That is the reported dead end: "we press the button and nothing happens".
 *
 * So the two questions are separated. The COUNTER stays honest (a past start is
 * not a complete field, and the sticky bar must keep saying so), while the CTA
 * stays TAPPABLE whenever a past start is the only thing outstanding — so
 * pressing it explains the problem instead of swallowing the click.
 */
globalThis.tdOnlyPastStartOutstanding = function tdOnlyPastStartOutstanding(state) {
  if (!state || !tdWhenStartIsPast(state)) return false;
  if (!state.startDate) return false;
  // Every OTHER required field must be filled, or this is a genuinely
  // incomplete trip and the disabled state is correct.
  const fields = tdGetActiveRequiredFields();
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f === 'startDate') continue;
    if (!tdFieldFilled(state, f)) return false;
  }
  return true;
};
