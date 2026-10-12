/**
 * src/components/PrepSteps.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * The trip's JOURNEY BAND — Plan → Brief → Depart — as ONE shared component.
 *
 * It used to be hand-written into the Trip Designer's PREVIEW panel, which
 * cost two things: collapsing that panel took the trip's stages with it, and
 * the Active Trip — the surface where step 3 actually happens — had no
 * equivalent at all. It now renders ON each surface's canvas head row, beside
 * the surface title (Trip Designer · Plan → Brief → Depart), from this single
 * owner — so the two can never disagree about the stages or the order. Each
 * head's lead/title group wraps, and below 640px takes a full row, so the band
 * drops under the title rather than overrunning a squeezed row.
 *
 * Steps are the trip's STAGES, not tabs: nothing here is clickable, so the
 * markup carries no button and no handler (the surface's own CTAs navigate).
 * A surface states the stage it is AT — TripPrepSteps.html(stage, opts) — and
 * the done/current split is DERIVED from that index, so a band can no longer
 * ship classes that disagree with its own stage.
 *
 * The stage a surface is at can be a READINESS, and the designer's is: it is
 * at Plan until every required field is answered (the predicate its deploy CTA
 * reads) and at Brief from then on. Plan cannot be a completed step while
 * CREATE TRIP is disabled — the band would be claiming the plan is done while
 * the CTA beside it says it is not (user report: Plan wore the green ✓ with the
 * CTA disabled, and Brief was the highlighted stage the user had not reached).
 * Both designer stages are named here so the surface picks one instead of
 * composing a class list of its own; the band it renders carries
 * `data-prep-stage`, which is how a refresh knows which one is already on
 * screen.
 *
 * Accessibility contract (AGENTS §5.2):
 *   • `role="list"` + a translated name → a screen reader hears "Trip
 *     preparation steps, list, 3 items" and each stage is a `listitem`. Before
 *     this, the whole band was one bare text run ("Plan Brief Depart") and its
 *     aria-label was not exposed at all. It sits inside the canvas head now,
 *     which is chrome, not a landmark — the surface's `h2` stays the heading
 *     and the band is a named list beside it.
 *   • the CURRENT stage carries `aria-current="step"` — the state used to be a
 *     `.active` class only, i.e. invisible to assistive tech, and the styling
 *     keys off this attribute so the paint cannot drift from the semantics.
 *   • a COMPLETED stage wears a visible ✓ and an `.sr-only` word, so "done" is
 *     never carried by colour alone.
 *   • the ordinal numbers and the → separators stay `aria-hidden`: the list
 *     position already states the order, and the arrows are decoration.
 *
 * Styling: the shared `.prep-*` chrome lives in
 * src/styles/styles/_shared-ui.css — it is a cross-view component now, so its
 * rules cannot live inside one view's stylesheet.
 *
 * Loaded via `<?!= include('src/components/PrepSteps.mjs'); ?>` in
 * index-shell.html beside TripSummaryChips/HeroRing, i.e. a classic include
 * that evaluates before the deferred module graph consuming it. The Trip
 * Designer's own import graph is hoisted above that block, so it resolves the
 * band LAZILY at mount (tdResolvePrepSteps in state.mjs/mount.mjs) instead of
 * reading window.TripPrepSteps at eval time.
 *
 * Attaches ONE documented global: window.TripPrepSteps.
 *
 * `data-prep-steps` is the band's LOOKUP hook, and it is not the `id`. An `id`
 * must be unique per document and each surface names its own (`td-prep-steps` /
 * `at-prep-steps`), which made the two surfaces' bands look like two components
 * when they are one — and pushed a refresh to find its band by a per-surface id.
 * The hook is stable and shared: a refresh asks for `[data-prep-steps]` scoped to
 * the surface it owns, which cannot collide with the other surface's band and
 * cannot go stale when a surface renames its id.
 */
(function () {
  'use strict';

  // Order is the trip's shape, not a preference: Plan → Brief → Depart.
  var STEPS = [
    { key: 'plan', num: '1', i18n: 'designer.steps.plan', label: 'Plan' },
    { key: 'brief', num: '2', i18n: 'designer.steps.prep', label: 'Brief' },
    { key: 'depart', num: '3', i18n: 'designer.steps.depart', label: 'Depart' }
  ];

  /** Index of a stage key, or -1 when the caller passed something else. */
  function stageIndex(key) {
    for (var i = 0; i < STEPS.length; i++) {
      if (STEPS[i].key === key) return i;
    }
    return -1;
  }

  /**
   * The band's markup with `active` as the current stage.
   * Every interpolated value is a literal from STEPS — no user text reaches
   * this string, so there is nothing to escape at this boundary.
   * @param {string} active  'plan' | 'brief' | 'depart'
   * @param {{ id?: string }} [opts]
   * @returns {string} HTML ('' when the stage is unknown, so a typo cannot
   *   render a band that claims a stage the trip is not on)
   */
  function html(active, opts) {
    var at = stageIndex(active);
    if (at === -1) return '';
    var id = (opts && opts.id) || 'prep-steps';
    var out = '<div class="prep-steps" data-prep-steps id="' + id + '" role="list"'
      + ' aria-label="Trip preparation steps"'
      + ' data-i18n-aria-label="designer.steps.title"'
      + ' data-prep-stage="' + active + '">';
    for (var i = 0; i < STEPS.length; i++) {
      var s = STEPS[i];
      var done = i < at;
      var current = i === at;
      out += '<span class="prep-step' + (done ? ' done' : '') + '" role="listitem"'
        + (current ? ' aria-current="step"' : '') + '>'
        + '<span class="prep-num" aria-hidden="true">' + s.num + '</span>'
        + '<span class="prep-lbl" data-i18n="' + s.i18n + '">' + s.label + '</span>'
        + (done
          ? '<span class="prep-mark" aria-hidden="true">\u2713</span>'
            + '<span class="sr-only" data-i18n="designer.steps.done">completed</span>'
          : '')
        + '</span>';
      if (i < STEPS.length - 1) {
        out += '<span class="prep-arw" aria-hidden="true">\u2192</span>';
      }
    }
    return out + '</div>';
  }

  window.TripPrepSteps = {
    STEPS: STEPS.slice(),
    // The stage each surface is AT. A new surface names its stage here rather
    // than copying a class list into its own template.
    DESIGNER_STAGE: 'brief',
    // …and the stage it is at BEFORE that, which is where a designer with an
    // incomplete plan really is: still planning. Same stage keys the band
    // already knows, so no surface invents markup to say "not done yet".
    DESIGNER_STAGE_INCOMPLETE: 'plan',
    ACTIVE_TRIP_STAGE: 'depart',
    stageIndex: stageIndex,
    html: html
  };
})();
