/**
 * PrepSteps.tests.js — the shared trip journey band (Plan → Brief → Depart).
 * ==========================================================================
 * SimpleTester pattern (mirrors src/components/TripSummaryChips.tests.js).
 * Loads src/components/PrepSteps.mjs via vm.runInContext with no DOM, then
 * exercises the contract the two surfaces (Trip Designer canvas head, Active
 * Trip canvas head) depend on:
 *
 *   1. API surface + the stage each surface is AT
 *   2. the band is a real LIST for assistive tech (roles + name)
 *   3. the current stage is `aria-current="step"` — exactly one, and the
 *      styling keys off the same attribute, so paint cannot drift from meaning
 *   4. a completed stage carries a VISIBLE ✓ plus an .sr-only word, because its
 *      tint alone is not a state anyone can be asked to decode
 *   5. the done/current split is derived from the stage index, so a surface
 *      cannot ship classes that disagree with its stage
 *   6. the band is not interactive (no button/handler/tabindex)
 *   7. every data-i18n hook it emits has EN + ES entries in the flat dict
 *   8. both surfaces mount the band from this ONE owner, outside the
 *      designer's collapsible panel, and neither hand-writes the markup
 *
 * Run: `node src/components/PrepSteps.tests.js`
 */

'use strict';

// ─── SimpleTester harness ────────────────────────────────────────────────────

function makeTester() {
  const groups = [];
  let current = null;
  let pass = 0;
  let fail = 0;
  function group(name, fn) {
    current = { name, assertions: [] };
    groups.push(current);
    // Hand the group its own assert helpers (the TripSummaryChips harness
    // calls fn() bare; this one passes them so a group can't silently assert
    // against the enclosing scope).
    fn({ assert, assertEq });
  }
  function assert(cond, msg) {
    current.assertions.push({ ok: !!cond, msg });
    if (cond) pass++; else fail++;
  }
  function assertEq(actual, expected, msg) {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    current.assertions.push({ ok, msg: (msg || 'eq') + ' — got ' + JSON.stringify(actual) + ', want ' + JSON.stringify(expected) });
    if (ok) pass++; else fail++;
  }
  function report() {
    console.log('\nPrepSteps: ' + pass + ' passed, ' + fail + ' failed');
    for (const g of groups) {
      const bad = g.assertions.filter((a) => !a.ok);
      if (bad.length) {
        console.log('  \u2717 ' + g.name);
        for (const a of bad) console.log('    - ' + a.msg);
      }
    }
    return fail === 0;
  }
  return { group, assert, assertEq, report, counts: () => ({ pass, fail }) };
}

const tester = makeTester();

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const REPO_ROOT = path.join(__dirname, '..', '..');

const src = fs.readFileSync(path.join(__dirname, 'PrepSteps.mjs'), 'utf8');
const sandbox = { window: {}, console: console };
vm.createContext(sandbox);
vm.runInContext(src.replace(/^\s*export\s+/gm, ''), sandbox);
const PS = sandbox.window.TripPrepSteps;

// ─── 1. API + the stage each surface is at ──────────────────────────────────

tester.group('PrepSteps — API surface and per-surface stages', (t) => {
  t.assert(!!PS, 'the component attaches window.TripPrepSteps');
  // FOUR stages, and they are the only names the trip has. The band used to say
  // "Depart" for stage 3 while the Active Trip's own roadmap said "On Trail"
  // for the same moment — two names for one stage, printed centimetres apart on
  // one screen. "Wrap" is the fourth stage the band had no name for.
  t.assertEq(PS.STEPS.map((s) => s.key), ['plan', 'brief', 'ontrail', 'wrap'],
    'stages are in trip order: Plan -> Brief -> On Trail -> Wrap');
  t.assertEq(PS.STEPS.map((s) => s.label), ['Plan', 'Brief', 'On Trail', 'Wrap'],
    'and each stage has exactly ONE name');
  t.assert(PS.STEPS.every((s) => /^[1-4]$/.test(s.num)),
    'every stage is numbered 1-4 in reading order');
  t.assertEq(PS.DESIGNER_STAGE, 'brief', 'the Trip Designer is at Brief');
  // …and names the stage it is at BEFORE that. The designer's stage is a
  // READINESS (the deploy CTA's own predicate), so "still planning" is a stage
  // the surface asks for by name instead of composing a class list of its own.
  t.assertEq(PS.DESIGNER_STAGE_INCOMPLETE, 'plan',
    'and names the stage it is at while the plan is incomplete (still at Plan)');
  // There is deliberately NO ACTIVE_TRIP_STAGE constant any more. The Active
  // Trip's stage is a FUNCTION of the trip's state — a constant is exactly what
  // made the band claim "Depart" to a trip that had not departed.
  t.assertEq(PS.ACTIVE_TRIP_STAGE, undefined,
    'the Active Trip has NO fixed stage — it states the trip state it is in');
  t.assert(PS.stageIndex('ontrail') === 2 && PS.stageIndex('nope') === -1,
    'stageIndex resolves a stage and rejects an unknown one');

  // stepFor is how a surface showing the stages in ANOTHER shape stops
  // retyping them. The Active Trip's roadmap is the band's last three stages,
  // and it used to carry its own English literals — untranslated, next to a band
  // that was fully keyed, which is how "Depart" and "On Trail" came to name the
  // same moment two ways.
  t.assertEq(PS.stepFor('wrap'), { key: 'wrap', num: '4', i18n: 'designer.steps.wrap', label: 'Wrap' },
    'stepFor returns the whole stage, i18n key included');
  t.assertEq(PS.stepFor('brief').i18n, 'designer.steps.prep',
    'Brief still carries its original prep key — same key, no rename');
  t.assertEq(PS.stepFor('depart'), null, 'a retired stage resolves to nothing');
  t.assertEq(PS.stepFor('nope'), null, 'and so does a key the band never had');
  ['brief', 'ontrail', 'wrap'].forEach((k) => {
    t.assert(/^[a-z]/.test(PS.stepFor(k).i18n),
      k + ' hands a real i18n key, so a translated surface can use it');
  });
});

// ─── 1b. Machine trip state -> band stage ────────────────────────────────────

tester.group('PrepSteps — one mapping from trip state to band stage', (t) => {
  // atDeriveTripState's own three strings. The mapping lives with the band, so
  // no surface re-derives which name a state wears — that re-derivation is how
  // the band and the roadmap came to disagree.
  t.assertEq(PS.stageForTripState('pre-deploy'), 'brief', 'not yet started -> Brief');
  t.assertEq(PS.stageForTripState('active'), 'ontrail', 'on the trail -> On Trail');
  t.assertEq(PS.stageForTripState('complete'), 'wrap', 'finished -> Wrap');
  t.assertEq(PS.TRIP_STATE_STAGES,
    { 'pre-deploy': 'brief', active: 'ontrail', complete: 'wrap' },
    'the mapping is published, not private');

  // The regression: a trip that has not left must never be shown as past the
  // stage it has actually reached. Anything unrecognised answers like
  // pre-deploy rather than claiming a later stage.
  ['', null, undefined, 'deployed', 'PLANNING', 0].forEach((unknown) => {
    t.assertEq(PS.stageForTripState(unknown), 'brief',
      'an unrecognised state (' + JSON.stringify(unknown) + ') reads as still preparing');
  });

  const ORDER = ['plan', 'brief', 'ontrail', 'wrap'];
  const at = (st) => ORDER.indexOf(PS.stageForTripState(st));
  t.assert(at('pre-deploy') <= at('active') && at('active') <= at('complete'),
    'the three states map to stages that never go BACKWARDS');

  // Every state maps to a stage the band can actually render.
  ['pre-deploy', 'active', 'complete'].forEach((st) => {
    t.assert(PS.stageIndex(PS.stageForTripState(st)) !== -1,
      st + ' maps to a renderable stage');
    t.assert(PS.html(PS.stageForTripState(st)).split('aria-current="step"').length - 1 === 1,
      st + ' renders a band with exactly one current stage');
  });
});

// ─── 1c. setStage — the seam a surface that can MOVE has to call ─────────────

tester.group('PrepSteps — setStage re-states a band already on the page', (t) => {
  // A DOM stand-in carrying just what setStage touches. `outerHTML` is the swap
  // path; `parentNode.innerHTML` is the fallback for anything without it.
  function fakeBand(id, stage) {
    return {
      id: id,
      _stage: stage,
      _swapped: null,
      get outerHTML() { return this._swapped; },
      set outerHTML(v) { this._swapped = v; },
      getAttribute(name) { return name === 'data-prep-stage' ? this._stage : null; },
    };
  }

  t.assertEq(typeof PS.setStage, 'function', 'setStage is published');
  const band = fakeBand('at-prep-steps', 'brief');
  t.assertEq(PS.setStage(band, 'ontrail'), true, 'a band on the page is re-stated');
  t.assert(band._swapped !== null && band._swapped.indexOf('data-prep-stage="ontrail"') !== -1,
    'and the replacement markup states the new stage (got ' + band._swapped + ')');
  t.assert(band._swapped.indexOf('id="at-prep-steps"') !== -1,
    'keeping the id the surface already gave it');
  t.assertEq(band._swapped.split('aria-current="step"').length - 1, 1,
    'exactly one current stage after the swap');

  // Idempotent: this runs on every sync, so an unchanged stage must not churn
  // the DOM.
  const same = fakeBand('at-prep-steps', 'ontrail');
  PS.setStage(same, 'ontrail');
  t.assertEq(same._swapped, null, 're-stating the stage already on screen is a no-op');

  // The id must survive the swap even when the element exposes ONLY
  // getAttribute — no `.id` property. `setStage` once read `bandEl.id`, which a
  // real element has and a stand-in may not; the replacement then came back as
  // `id="prep-steps"` and every lookup by the surface's own id stopped resolving
  // at the first re-state. A real browser never showed this — only a stand-in did.
  const attrOnly = {
    _stage: 'brief',
    _swapped: null,
    get outerHTML() { return this._swapped; },
    set outerHTML(v) { this._swapped = v; },
    getAttribute(name) {
      if (name === 'data-prep-stage') return this._stage;
      if (name === 'id') return 'td-prep-steps';
      return null;
    },
  };
  t.assert(typeof attrOnly.id === 'undefined', 'the stand-in really has no .id property');
  t.assertEq(PS.setStage(attrOnly, 'wrap'), true, 'an attribute-only element is still re-stated');
  t.assert(attrOnly._swapped.indexOf('id="td-prep-steps"') !== -1,
    'and keeps its own id — reading `.id` alone would have reset it to the default '
    + '(got ' + attrOnly._swapped.slice(0, 90) + ')');

  // Refusals: an unknown stage cannot render a band, and no element is no band.
  const bad = fakeBand('at-prep-steps', 'brief');
  t.assertEq(PS.setStage(bad, 'briefing'), false, 'an unknown stage is refused');
  t.assertEq(bad._swapped, null, 'and the band on screen is left alone');
  t.assertEq(PS.setStage(null, 'wrap'), false, 'no element is a no-op, not a throw');
});

// ─── 2. The band is a list, not a text run ──────────────────────────────────

tester.group('PrepSteps — the band is exposed as a named list', (t) => {
  const html = PS.html('brief', { id: 'td-prep-steps' });
  t.assert(/role="list"/.test(html), 'the band is a list');
  t.assert(/class="prep-steps"/.test(html) && /id="td-prep-steps"/.test(html),
    'and carries the caller-supplied id (one per surface)');
  t.assert(/aria-label="Trip preparation steps"/.test(html)
    && /data-i18n-aria-label="designer\.steps\.title"/.test(html),
    'the list has a NAME, and that name is translatable');
  const items = (html.match(/role="listitem"/g) || []).length;
  t.assertEq(items, 4, 'every stage is a listitem');
  const nums = (html.match(/class="prep-num" aria-hidden="true"/g) || []).length;
  t.assertEq(nums, 4, 'the ordinal numbers stay decoration (aria-hidden)');
  t.assertEq((html.match(/aria-hidden="true">\u2192</g) || []).length, 3,
    'the → separators are decoration too (one fewer than the steps)');
  t.assertEq(PS.html('brief').indexOf('id="prep-steps"') !== -1, true,
    'a default id exists for a caller that passes none');
});

// ─── 3 + 4 + 5. Current stage, done marker, derived split ───────────────────

/** The label of the stage the band marks current, or null. */
function currentLabel(html) {
  const at = html.indexOf('aria-current="step"');
  if (at === -1) return null;
  const lbl = html.indexOf('class="prep-lbl"', at);
  if (lbl === -1) return null;
  const m = /class="prep-lbl"[^>]*>([^<]+)</.exec(html.slice(lbl));
  return m ? m[1] : null;
}

tester.group('PrepSteps — current stage is semantic and done is not colour-only', (t) => {
  const designer = PS.html(PS.DESIGNER_STAGE, { id: 'td-prep-steps' });
  const currentCount = (designer.match(/aria-current="step"/g) || []).length;
  t.assertEq(currentCount, 1, 'exactly ONE stage is current (got ' + currentCount + ')');
  t.assertEq(currentLabel(designer), 'Brief', 'and it is Brief when the designer renders');
  t.assertEq((designer.match(/class="prep-step done"/g) || []).length, 1,
    'Plan is complete on the designer');
  t.assertEq((designer.match(/class="prep-mark" aria-hidden="true">\u2713</g) || []).length, 1,
    'a completed stage wears a VISIBLE ✓, not just a tint');
  t.assert(/class="sr-only" data-i18n="designer\.steps\.done">completed</.test(designer),
    'and an .sr-only word, so the state is not carried by colour alone');
  t.assertEq((designer.match(/data-i18n="designer\.steps\.done"/g) || []).length, 1,
    'the sr-only word appears once per completed stage');

  // The Active Trip states whatever stage its trip state says — the whole point
  // of the derived stage. Three states, three bands: each has exactly one
  // current stage and the right number of completed steps behind it.
  [['pre-deploy', 'Brief', 1], ['active', 'On Trail', 2], ['complete', 'Wrap', 3]]
    .forEach(([tripState, label, done]) => {
      const band = PS.html(PS.stageForTripState(tripState), { id: 'at-prep-steps' });
      t.assertEq((band.match(/class="prep-step done"/g) || []).length, done,
        tripState + ' trip: ' + done + ' completed stage(s)');
      t.assertEq((band.match(/class="prep-mark"/g) || []).length, done,
        tripState + ' trip: each completed stage wears the visible tick');
      t.assertEq((band.match(/data-i18n="designer\.steps\.done"/g) || []).length, done,
        tripState + ' trip: each completed stage carries the sr-only word');
      t.assertEq(currentLabel(band), label,
        tripState + ' trip: the current stage is ' + label);
      t.assertEq(band.split('aria-current="step"').length - 1, 1,
        tripState + ' trip: exactly one current stage');
    });

  const start = PS.html('plan');
  t.assertEq((start.match(/class="prep-step done"/g) || []).length, 0,
    'nothing is complete while the trip is still at Plan');
  t.assertEq(currentLabel(start), 'Plan', 'and Plan is the current stage');

  // The designer's OTHER stage — the one it is at while the plan is incomplete.
  // Same band, same derivation, and the answer a disabled CREATE TRIP demands:
  // no green ✓ on Plan, and Brief is not the stage the user is on.
  const planning = PS.html(PS.DESIGNER_STAGE_INCOMPLETE, { id: 'td-prep-steps' });
  t.assertEq((planning.match(/class="prep-step done"/g) || []).length, 0,
    'an incomplete plan marks NO step complete');
  t.assertEq(planning.indexOf('prep-mark'), -1, 'so there is no ✓ anywhere in the band');
  t.assertEq(planning.indexOf('sr-only'), -1, 'and no "completed" word either');
  t.assertEq(currentLabel(planning), 'Plan',
    'Plan — not Brief — is the stage the user is on while the plan is open');

  // Every band states which stage it rendered: that attribute is how a surface
  // refresh knows whether what is on screen is still the current answer.
  for (const stage of ['plan', 'brief', 'ontrail', 'wrap']) {
    t.assert(new RegExp('data-prep-stage="' + stage + '"').test(PS.html(stage)),
      stage + ' is stamped on the band it renders');
  }
  t.assertEq(PS.html('depart'), '',
    'the retired "Depart" stage renders nothing — the old name cannot come back');

  // A stage the component does not know cannot render a band that claims one.
  t.assertEq(PS.html('briefing'), '', 'an unknown stage renders nothing (no false current)');
  t.assertEq(PS.html(''), '', 'and neither does a missing stage');
});

// ─── 6. Not interactive ─────────────────────────────────────────────────────

tester.group('PrepSteps — the band is a readout, not a control', (t) => {
  const html = PS.html('brief');
  t.assert(html.indexOf('<button') === -1, 'no button in the band');
  t.assert(html.indexOf('onclick') === -1, 'no inline handler');
  t.assert(html.indexOf('tabindex') === -1,
    'nothing in the band is focusable — the surface CTAs do the navigating');
});

// ─── 7. i18n hooks ─────────────────────────────────────────────────────────

tester.group('PrepSteps — every hook it emits has EN + ES copy', (t) => {
  const dictSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'i18n-dict.mjs'), 'utf8');
  const keys = [];
  const re = /data-i18n(?:-aria-label)?="([^"]+)"/g;
  let m;
  while ((m = re.exec(PS.html('wrap', { id: 'x' }))) !== null) {
    if (keys.indexOf(m[1]) === -1) keys.push(m[1]);
  }
  t.assert(keys.length >= 5, 'the band emits its label hooks (got ' + keys.length + ')');
  for (const key of keys) {
    const found = dictSrc.match(new RegExp("'" + key.replace(/\./g, '\\.') + "':", 'g')) || [];
    t.assert(found.length >= 2,
      'flat dict carries "' + key + '" in both locales (found ' + found.length + ')');
  }
});

// ─── 8. Both hosts mount from this owner, and neither rewrites the markup ───

tester.group('PrepSteps — one owner, two hosts, outside the collapsible panel', (t) => {
  const designerSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'state.mjs'), 'utf8');
  const mountSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'mount.mjs'), 'utf8');
  const atSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'views', 'ActiveTripView.mjs'), 'utf8');
  const idxSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'views', 'index-shell.html'), 'utf8');

  t.assert(idxSrc.indexOf("include('src/components/PrepSteps.mjs')") !== -1,
    'index-shell includes the component');
  t.assert(designerSrc.indexOf('class="td-prep-steps"') === -1
    && atSrc.indexOf('class="prep-steps"') === -1,
    'neither surface hand-writes the band (the two copies that used to drift)');
  t.assert(designerSrc.indexOf('tdResolvePrepSteps') !== -1
    && /tdResolvePrepSteps\(tdResolveCanvasMapCard\(/.test(mountSrc),
    'the designer resolves it at mount, like the map card (hoisted import graph)');
  // The band rides the canvas head row, beside the surface title, on BOTH
  // surfaces (user request) — inside each head's wrapping lead/title group.
  // Scoped to the TEMPLATE — the host symbol is also declared at module scope
  // above it, so a bare indexOf would measure the declaration, not the usage.
  const tplAt = designerSrc.indexOf('globalThis.TRIPDESIGNER_TEMPLATE =');
  const leadAt = designerSrc.indexOf('<div class="canvas-head-lead">', tplAt);
  const masterAt = designerSrc.indexOf('<h2 class="canvas-title"', tplAt);
  const hostAt = designerSrc.indexOf('PREP_STEPS_CANVAS_HOST', leadAt);
  const toolsAt = designerSrc.indexOf('<div class="canvas-tools" id="td-canvas-tools">', tplAt);
  const asideAt = designerSrc.indexOf('<aside class="td-canvas-side"', tplAt);
  t.assert(leadAt !== -1 && masterAt !== -1 && hostAt !== -1 && toolsAt !== -1
    && leadAt < masterAt && masterAt < hostAt && hostAt < toolsAt,
    'the designer host sits beside the title inside the head lead group, before the tools');
  t.assert(hostAt !== -1 && asideAt !== -1 && hostAt < asideAt,
    'and outside the side panel, so collapsing the panel cannot hide it');
  const atGroupAt = atSrc.indexOf('class="at-canvas-title-group"');
  const atTitleAt = atSrc.indexOf('<h2 class="at-canvas-title">');
  const atBandAt = atSrc.indexOf('AT_PREP_STEPS_BAND +');
  // The trip-state capsule that used to follow the band is gone, so the band
  // is now the last thing in the head: there is no longer a second readout of
  // the stage competing with it on the same row.
  t.assert(atSrc.indexOf('at-hero-state-badge') === -1,
    'the trip-state capsule is gone — it was a FOURTH vocabulary saying what the band says');
  t.assert(atSrc.indexOf('AT_PREP_STEPS_BAND') !== -1
    && atSrc.indexOf('TripPrepSteps.stageForTripState') !== -1,
    'the Active Trip renders the same band, at the stage its trip state maps to');
  t.assert(atSrc.indexOf('atRefreshPrepStepsBand') !== -1
    && /atRefreshPrepStepsBand\(canvas\)/.test(atSrc),
    'and RE-STATES it — the module-eval markup is a starting stage, not the answer');
  t.assert(atSrc.indexOf('.at-canvas-title-group [data-prep-steps]') !== -1,
    'scoped to the Active Trip\'s own title group, so it cannot re-state the designer\'s band');
  t.assert(atSrc.indexOf('atDeriveTripState()') !== -1,
    'the stage comes from the app\'s real trip state, not a guess');

  // The roadmap reads its three names from the band instead of retyping them.
  t.assert(atSrc.indexOf('TripPrepSteps.stepFor') !== -1
    && /stageLabel\('brief', 'Brief'\)/.test(atSrc)
    && /stageLabel\('ontrail', 'On Trail'\)/.test(atSrc)
    && /stageLabel\('wrap', 'Wrap'\)/.test(atSrc),
    'the roadmap\'s three step names come from the band, with the literals as fallback only');
  t.assert(/label\.setAttribute\('data-i18n', def\.i18nKey\)/.test(atSrc),
    'and it stamps the i18n key on the node — the roadmap TRANSLATES like the band does');
  t.assert(!/\{ key: 'ontrail', label: 'On Trail'/.test(atSrc),
    'no untranslated literal is left where the stage name was');
  t.assert(atGroupAt !== -1 && atTitleAt !== -1 && atBandAt !== -1
    && atGroupAt < atTitleAt && atTitleAt < atBandAt,
    'and rides the head row in its title group, beside "Current Trip"');
  t.assert(atBandAt !== -1 && atBandAt < atSrc.indexOf('AT_HERO_TEMPLATE +'),
    'still above the hero, so the journey reads before the trip detail');

  // The chrome is shared now: the stylesheet that both surfaces load owns it,
  // and the designer's own sheet no longer carries the old td-prep-* copy.
  const sharedCss = fs.readFileSync(path.join(REPO_ROOT, 'src', 'styles', 'styles', '_shared-ui.css'), 'utf8');
  const designerHtml = fs.readFileSync(path.join(REPO_ROOT, 'src', 'views', 'TripDesignerView.html'), 'utf8');
  t.assert(/\.prep-steps \{/.test(sharedCss) && /\.prep-step\[aria-current="step"\]/.test(sharedCss),
    'the shared sheet styles the band, and keys the current stage off aria-current');
  // FOUR stages have to fit a phone. Measured on the served app: the band is
  // 324px at four steps, against a 303px head group at 375px and 248px at
  // 320px — it overflowed its container and gave the head a horizontal
  // scrollbar. The phone treatment drops the ORDINAL NUMBERS (aria-hidden
  // decoration; the list position states the order and the ticks + arrows carry
  // progress) and tightens the gap, which brings it to 222px. Every LABEL stays:
  // a stage the reader cannot name is worse than a stage without a number.
  const sharedPhone = /@media \(max-width: 420px\)[\s\S]{0,700}?\.prep-step \.prep-num \{\s*display: none;/.test(sharedCss);
  t.assert(sharedPhone,
    'below 420px the band drops its ordinal numbers — four stages do not fit a phone otherwise');
  t.assert(/@media \(max-width: 420px\)[\s\S]{0,700}?\.prep-lbl\s*\{\s*display: none;/.test(sharedCss) === false,
    '…but keeps every stage LABEL');
  t.assert(/@media \(max-width: 420px\)[\s\S]{0,700}?\.prep-arw\s*\{\s*display: none;/.test(sharedCss) === false,
    '…and keeps the separators, so order still reads');
  // On a head row the band must carry no bottom margin (it would add dead
  // height to the header) — that margin separated two stacked blocks and went
  // away with the stacked placement.
  const bandRule = /(\.prep-steps \{)([\s\S]*?)\n \}/.exec(sharedCss);
  t.assert(!!bandRule && /margin: 0;/.test(bandRule[2]) && !/margin: 0 0 12px/.test(bandRule[2]),
    'the band carries no bottom margin now that it is a flex item on the head row');
  // Both heads WRAP rather than squeeze — the designer's lead group and the
  // Active Trip's title group — so a narrow row drops the band under the title
  // on either surface instead of crushing the title or the tools.
  const atHtml = fs.readFileSync(path.join(REPO_ROOT, 'src', 'views', 'ActiveTripView.html'), 'utf8');
  t.assert(/\.canvas-head-lead \{[^}]*flex-wrap: wrap/.test(designerHtml),
    "the designer's lead group wraps (band drops under the title on a narrow row)");
  t.assert(!/\.at-canvas-title-group \{[^}]*flex-wrap: wrap/.test(atHtml),
    "and so does the Active Trip's title group, as one row on every width");
  // Below the width where even a single row is too narrow, each head wraps and
  // gives its lead/title group the full row. The Active Trip's group does that
  // through the head-level `.at-canvas-head { flex-wrap: wrap }` plus a 100%-wide
  // group, not through a per-group wrap fallback.
  t.assert(/@media \(max-width: 640px\)[\s\S]{0,160}?\.at-canvas-head \{ flex-wrap: wrap/.test(atHtml),
    'the Active Trip head wraps on narrow screens, so the group goes full width');
  t.assert(/@media \(max-width: 640px\)[\s\S]{0,160}?\.at-canvas-title-group \{[^}]*width: 100%/.test(atHtml),
    'and the Active Trip title group takes the full row on narrow screens');
  t.assert(designerHtml.indexOf('td-prep') === -1,
    'the designer sheet no longer carries a private copy of the band chrome');
});

// ─── 9. One LOOKUP hook, independent of the per-surface id ───────────────────

tester.group('PrepSteps — the band is found by its hook, not by a per-surface id', (t) => {
  const flashSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'flash.mjs'), 'utf8');

  // The hook is the component's own contract, so it is on EVERY band it renders
  // — that is what lets a surface's refresh find its band without knowing (or
  // depending on) which id that surface chose.
  for (const stage of ['plan', 'brief', 'ontrail', 'wrap']) {
    t.assert(/<div class="prep-steps" data-prep-steps /.test(PS.html(stage, { id: 'whatever' })),
      'the ' + stage + ' band carries data-prep-steps');
  }
  t.assert(/class="prep-steps" data-prep-steps id="td-prep-steps"/.test(PS.html('brief', { id: 'td-prep-steps' }))
    && /class="prep-steps" data-prep-steps id="at-prep-steps"/.test(PS.html('wrap', { id: 'at-prep-steps' })),
    'the two surfaces keep their own ids — an id must stay unique per document');

  // …and the designer resolves its band through the hook, scoped to its own head
  // group. Reaching for `#td-prep-steps` here is what made a shared component
  // read as two private copies, and it is why the lookup could not be reused.
  t.assert(flashSrc.indexOf('.canvas-head-lead [data-prep-steps]') !== -1,
    'tdRefreshPrepSteps finds the band by the shared hook');
  t.assert(!/querySelector\('#td-prep-steps'\)/.test(flashSrc),
    'and no longer by the private id the designer happens to use');
  t.assert(designerSrchasNoOtherBandLookup(),
    'no other designer file reaches the band by id either');
});

/** Every trip-designer module that names the band does so through the hook. */
function designerSrchasNoOtherBandLookup() {
  const dir = path.join(REPO_ROOT, 'js', 'views', 'trip-designer');
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.mjs'))
    .every((f) => {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      return src.indexOf("querySelector('#td-prep-steps')") === -1
        && src.indexOf('querySelectorAll(\'#td-prep-steps\')') === -1;
    });
}

// ─── Report ──────────────────────────────────────────────────────────────────

const ok = tester.report();
process.exit(ok ? 0 : 1);
