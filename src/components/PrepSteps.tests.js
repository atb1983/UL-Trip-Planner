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
  t.assertEq(PS.STEPS.map((s) => s.key), ['plan', 'brief', 'depart'], 'stages are in trip order');
  t.assertEq(PS.DESIGNER_STAGE, 'brief', 'the Trip Designer is at Brief');
  // …and names the stage it is at BEFORE that. The designer's stage is a
  // READINESS (the deploy CTA's own predicate), so "still planning" is a stage
  // the surface asks for by name instead of composing a class list of its own.
  t.assertEq(PS.DESIGNER_STAGE_INCOMPLETE, 'plan',
    'and names the stage it is at while the plan is incomplete (still at Plan)');
  t.assertEq(PS.ACTIVE_TRIP_STAGE, 'depart', 'the Active Trip is at Depart');
  t.assert(PS.stageIndex('depart') === 2 && PS.stageIndex('nope') === -1,
    'stageIndex resolves a stage and rejects an unknown one');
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
  t.assertEq(items, 3, 'every stage is a listitem');
  const nums = (html.match(/class="prep-num" aria-hidden="true"/g) || []).length;
  t.assertEq(nums, 3, 'the ordinal numbers stay decoration (aria-hidden)');
  t.assertEq((html.match(/aria-hidden="true">\u2192</g) || []).length, 2,
    'the → separators are decoration too');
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

  const at = PS.html(PS.ACTIVE_TRIP_STAGE, { id: 'at-prep-steps' });
  t.assertEq((at.match(/class="prep-step done"/g) || []).length, 2,
    'the Active Trip has Plan AND Brief complete');
  t.assertEq((at.match(/class="prep-mark"/g) || []).length, 2, 'both wear the ✓');
  t.assertEq(currentLabel(at), 'Depart', 'and Depart is the current stage there');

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
  for (const stage of ['plan', 'brief', 'depart']) {
    t.assert(new RegExp('data-prep-stage="' + stage + '"').test(PS.html(stage)),
      stage + ' is stamped on the band it renders');
  }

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
  while ((m = re.exec(PS.html('depart', { id: 'x' }))) !== null) {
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
  const atBadgeAt = atSrc.indexOf('data-bind="at-hero-state-badge"');
  t.assert(atSrc.indexOf('AT_PREP_STEPS_BAND') !== -1
    && atSrc.indexOf('window.TripPrepSteps.ACTIVE_TRIP_STAGE') !== -1,
    'the Active Trip renders the same band for its own stage');
  t.assert(atGroupAt !== -1 && atTitleAt !== -1 && atBandAt !== -1 && atBadgeAt !== -1
    && atGroupAt < atTitleAt && atTitleAt < atBandAt && atBandAt < atBadgeAt,
    'and rides the head row in its title group, beside "Current Trip" and before the state badge');
  t.assert(atBandAt !== -1 && atBandAt < atSrc.indexOf('AT_HERO_TEMPLATE +'),
    'still above the hero, so the journey reads before the trip detail');

  // The chrome is shared now: the stylesheet that both surfaces load owns it,
  // and the designer's own sheet no longer carries the old td-prep-* copy.
  const sharedCss = fs.readFileSync(path.join(REPO_ROOT, 'src', 'styles', 'styles', '_shared-ui.css'), 'utf8');
  const designerHtml = fs.readFileSync(path.join(REPO_ROOT, 'src', 'views', 'TripDesignerView.html'), 'utf8');
  t.assert(/\.prep-steps \{/.test(sharedCss) && /\.prep-step\[aria-current="step"\]/.test(sharedCss),
    'the shared sheet styles the band, and keys the current stage off aria-current');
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
  t.assert(/\.at-canvas-title-group \{[^}]*flex-wrap: wrap/.test(atHtml),
    "and so does the Active Trip's title group, so the two reflow alike");
  // And below the width where even a wrapped row is too narrow for the band,
  // each group takes a FULL row — otherwise the ~240px band overflows the ~200px
  // a squeezed group is left with (measured at 375px before this fallback).
  t.assert(/@media \(max-width: 640px\)[\s\S]{0,160}?\.canvas-head-lead \{ flex-basis: 100%/.test(designerHtml),
    'the designer gives the lead group its own row on narrow screens');
  t.assert(/@media \(max-width: 640px\)[\s\S]{0,160}?\.at-canvas-title-group \{ flex-basis: 100%/.test(atHtml),
    'and the Active Trip gives its title group one too');
  t.assert(designerHtml.indexOf('td-prep') === -1,
    'the designer sheet no longer carries a private copy of the band chrome');
});

// ─── 9. One LOOKUP hook, independent of the per-surface id ───────────────────

tester.group('PrepSteps — the band is found by its hook, not by a per-surface id', (t) => {
  const flashSrc = fs.readFileSync(path.join(REPO_ROOT, 'js', 'views', 'trip-designer', 'flash.mjs'), 'utf8');

  // The hook is the component's own contract, so it is on EVERY band it renders
  // — that is what lets a surface's refresh find its band without knowing (or
  // depending on) which id that surface chose.
  for (const stage of ['plan', 'brief', 'depart']) {
    t.assert(/<div class="prep-steps" data-prep-steps /.test(PS.html(stage, { id: 'whatever' })),
      'the ' + stage + ' band carries data-prep-steps');
  }
  t.assert(/class="prep-steps" data-prep-steps id="td-prep-steps"/.test(PS.html('brief', { id: 'td-prep-steps' }))
    && /class="prep-steps" data-prep-steps id="at-prep-steps"/.test(PS.html('depart', { id: 'at-prep-steps' })),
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
