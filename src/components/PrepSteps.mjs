/**
 * src/components/PrepSteps.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * The trip's JOURNEY BAND — Plan → Brief → On Trail → Wrap — as ONE shared
 * component: the Trip Designer renders it beside its own title.
 *
 * It used to be hand-written into the designer's PREVIEW panel, which cost two
 * things: collapsing that panel took the trip's stages with it, and the band
 * ended up existing twice (a designer copy and the Active Trip's). It now rides
 * the designer's canvas head lead group, beside the surface title, from this
 * single owner.
 *
 * The Active Trip no longer renders it (user request, 2026-10). That surface
 * stated the trip's stage TWICE — here, under "Current Trip", and in the
 * three-phase roadmap below — and the roadmap is the copy a user acts on. The
 * roadmap still reads its three names from here (`stepFor`), so there is one
 * vocabulary even though there is one band.
 *
 * The designer's lead group wraps, and below 640px takes a full row, so the band
 * drops under the title rather than overrunning a squeezed row.
 *
 * Steps are the trip's STAGES, not tabs: nothing here is clickable, so the
 * markup carries no button and no handler (the surface's own CTAs navigate).
 * A surface states the stage it is AT — TripPrepSteps.html(stage, opts) — and
 * the done/current split is DERIVED from that index, so a band can no longer
 * ship classes that disagree with its own stage.
 *
 * The stage the designer is at is a READINESS: it is at Plan until every
 * required field is answered (the predicate its deploy CTA reads) and at Brief
 * from then on. Plan cannot be a completed step while CREATE TRIP is disabled —
 * the band would be claiming the plan is done while the CTA beside it says it is
 * not (user report: Plan wore the green ✓ with the CTA disabled, and Brief was
 * the highlighted stage the user had not reached). Both designer stages are
 * named here so the designer picks one instead of composing a class list of its
 * own; the band it renders carries `data-prep-stage`, which is how a refresh
 * knows which one is already on screen.
 *
 * Accessibility contract (AGENTS §5.2):
 *   • `role="list"` + a translated name → a screen reader hears "Trip
 *     preparation steps, list, 4 items" and each stage is a `listitem`. Before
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
 * `data-prep-steps` is the band's LOOKUP hook, and it is not the `id`. The host
 * names the id (`td-prep-steps`, from the designer's own host element) and a
 * refresh resolves the band through the hook scoped to the container it owns
 * (`.canvas-head-lead`) — an `id` is a document-unique name, not an identity, and
 * a refresh that reached for it would look like it owned a private copy of the
 * band.
 *
 * Review trail: `proposal/prep-steps-capture/README.md` holds real-app captures
 * of the band, taken when the designer and the Active Trip both rendered it (it
 * is the designer's alone now), with what each capture settled — the band and the
 * roadmap naming the same stage — and how to reproduce them.
 */
(function () {
  'use strict';

  // Order is the trip's shape, not a preference: Plan \u2192 Brief \u2192 On Trail \u2192 Wrap.
  //
  // Four stages, and they are the ONLY names the trip has. The band used to say
  // "Depart" for stage 3 while the Active Trip's own roadmap said "On Trail"
  // for the same moment \u2014 two names for one stage, printed centimetres apart
  // on one screen, disagreeing about which step you were on (the band put its
  // stage 3 at position 3; the roadmap called that position "On Trail", and
  // "Wrap" was the fourth stage the band had no name for). One vocabulary now:
  // the four stages the trip actually has, and the three machine trip states map
  // onto the last three of them (see `stageForTripState`).
  //
  // Key `brief` keeps i18n key `designer.steps.prep` \u2014 that key says `prep`
  // because that is what it was first, and renaming a live key is a migration,
  // not a tidy-up. Same key, same EN + ES values.
  var STEPS = [
    { key: 'plan', num: '1', i18n: 'designer.steps.plan', label: 'Plan' },
    { key: 'brief', num: '2', i18n: 'designer.steps.prep', label: 'Brief' },
    { key: 'ontrail', num: '3', i18n: 'designer.steps.ontrail', label: 'On Trail' },
    { key: 'wrap', num: '4', i18n: 'designer.steps.wrap', label: 'Wrap' }
  ];

  // The band stage for a machine trip state \u2014 the three strings
  // `atDeriveTripState` returns ('pre-deploy' | 'active' | 'complete'). The
  // mapping lives HERE, beside the vocabulary it maps into, so no surface
  // re-derives which name a state wears: that re-derivation is how the band and
  // the roadmap came to disagree.
  //
  // Only the designer renders a band, and it asks for its stage by NAME
  // (`DESIGNER_STAGE` / `DESIGNER_STAGE_INCOMPLETE`), so nothing in the app
  // consumes this mapping today: it stays published as the component's own
  // answer for "which stage is this trip at", and the suite exercises it.
  var TRIP_STATE_STAGES = {
    'pre-deploy': 'brief',
    'active': 'ontrail',
    'complete': 'wrap'
  };

  /** Index of a stage key, or -1 when the caller passed something else. */
  function stageIndex(key) {
    for (var i = 0; i < STEPS.length; i++) {
      if (STEPS[i].key === key) return i;
    }
    return -1;
  }

  /**
   * One stage by key — `{ key, num, i18n, label }` — or null.
   *
   * Published so a surface that shows the trip's stages in ANOTHER shape reads
   * the names from here rather than retyping them — which is what the Active
   * Trip's roadmap (Brief → On Trail → Wrap, the band's own last three stages)
   * does now that it renders no band of its own. It used to carry its own
   * English literals, untranslated, which is how "Depart" and "On Trail" came
   * to name the same moment two ways on one screen.
   */
  function stepFor(key) {
    var at = stageIndex(key);
    return at === -1 ? null : STEPS[at];
  }

  /**
   * The stage a trip in `tripState` is at. An unknown state falls back to what
   * `pre-deploy` gives, because "still preparing" is the honest reading of a
   * state nobody recognises \u2014 and claiming a LATER stage for an unknown state
   * is exactly how the band came to say "Depart" to a trip that had not left.
   * @param {string} tripState
   * @returns {string} a stage key
   */
  function stageForTripState(tripState) {
    var stage = TRIP_STATE_STAGES[String(tripState == null ? '' : tripState)];
    return stage || TRIP_STATE_STAGES['pre-deploy'];
  }

  /**
   * The band's markup with `active` as the current stage.
   * Every interpolated value is a literal from STEPS \u2014 no user text reaches
   * this string, so there is nothing to escape at this boundary.
   * @param {string} active  'plan' | 'brief' | 'ontrail' | 'wrap'
   * @param {{ id?: string }} [opts]
   * @returns {string} HTML ('' when the stage is unknown, so a typo cannot
   *   render a band that claims a stage the trip is not on)
   */
  function html(active, opts) {
    var at = stageIndex(active);
    if (at === -1) return '';
    var id = (opts && opts.id) || 'prep-steps';
    var out = '<div class="prep-steps" data-prep-steps id="' + id + '" role="list"'
      + ' aria-label="' + ((typeof window!=='undefined'&&window.globalT&&window.globalT('widget.prepSteps.aria')!=='widget.prepSteps.aria')?window.globalT('widget.prepSteps.aria'):'Trip preparation steps') + '"'
      + ' data-i18n-aria-label="designer.steps.title"'
      + ' data-prep-stage="' + active + '" hidden>';
    for (var i = 0; i < STEPS.length; i++) {
      var s = STEPS[i];
      var done = i < at;
      var current = i === at;
      out += '<span class="prep-step' + (done ? ' done' : '') + '" role="listitem"'
        + (current ? ' aria-current="step"' : '')
        + '>'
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

  /**
   * Re-state a band that is ALREADY on the page.
   *
   * The band was frozen markup on every surface that can change stage: the
   * Active Trip builds it at module-eval and never re-stated it, so it claimed
   * the same stage forever \u2014 including "Depart" for a trip that had not
   * departed. A surface that can move must call this.
   *
   * It takes the BAND ELEMENT, not a root: the host already knows how to find
   * its own band (the designer scopes to `.canvas-head-lead`), and a root-scoped
   * lookup is how a refresh ends up re-stating somebody else's band.
   *
   * Swaps the whole element rather than editing the four steps in place,
   * because this component owns the band's markup \u2014 editing the classes here
   * would be a second copy of it. Idempotent: a no-op when the stage on screen
   * is already the one asked for, so a caller may run it on every sync.
   *
   * @param {Element} bandEl
   * @param {string} stage
   * @returns {boolean} whether the band now states `stage`
   */
  function setStage(bandEl, stage) {
    if (!bandEl || stageIndex(stage) === -1) return false;
    if (bandEl.getAttribute && bandEl.getAttribute('data-prep-stage') === stage) return true;
    // Read the id through getAttribute, not `.id`. A DOM element exposes both,
    // but anything standing in for one may only have getAttribute — and reading
    // `.id` alone silently produced an undefined id, so the replacement band came
    // back as `id="prep-steps"` and every lookup by the surface's own id (CSS,
    // `#td-prep-steps`, aria) stopped resolving at the first re-state.
    var id = (bandEl.getAttribute && bandEl.getAttribute('id')) || bandEl.id || undefined;
    var next = html(stage, { id: id });
    if (!next) return false;
    if ('outerHTML' in bandEl) { bandEl.outerHTML = next; return true; }
    // No outerHTML (a stand-in element): fall back to replacing the parent's
    // contents. Still this component's markup, never a hand-built one.
    if (bandEl.parentNode) { bandEl.parentNode.innerHTML = next; return true; }
    return false;
  }

  window.TripPrepSteps = {
    STEPS: STEPS.slice(),
    // The stage each surface is AT. A new surface names its stage here rather
    // than copying a class list into its own template.
    DESIGNER_STAGE: 'brief',
    // \u2026and the stage it is at BEFORE that, which is where a designer with an
    // incomplete plan really is: still planning. Same stage keys the band
    // already knows, so no surface invents markup to say "not done yet".
    DESIGNER_STAGE_INCOMPLETE: 'plan',
    TRIP_STATE_STAGES: TRIP_STATE_STAGES,
    stageForTripState: stageForTripState,
    stageIndex: stageIndex,
    stepFor: stepFor,
    html: html,
    setStage: setStage
  };
})();
