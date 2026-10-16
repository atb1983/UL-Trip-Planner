/**
 * TravelHelperCatalog.tests.js — the advice CONTEXT's trip recognition.
 *
 * User report behind these assertions: the Trip Advice panel's header read
 * "No active trip — general advice only" over a trip the user was actively
 * planning. The context derived `hasTrip` from the trip state machine's PHASE
 * alone (`phase !== 'pre-deploy'`), and `atDeriveTripState()` reports
 * 'pre-deploy' for exactly that user: a draft exists, nothing has been
 * deployed yet. So the panel told every planning user they had no trip, and
 * served them general advice.
 *
 * The app has three trip contexts and they must agree on what "a trip" means.
 * `tipsData.mjs::resolveTipsContext` (the Today's Tips widget) and
 * `TrailTipsWidget.mjs` both set `hasTrip = true` when the draft seam returns a
 * draft — TravelHelperCatalog.mjs is the sibling that dropped that line. Group 5
 * pins the invariant directly: the same (draft, phase) fixture must produce the
 * same `hasTrip` in both resolvers, so a future edit to one cannot silently
 * re-split the meaning.
 *
 * Run:    node src/services/TravelHelperCatalog.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class Tester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  assert(condition, message) {
    if (condition) { this.passed++; }
    else { this.failed++; this.failures.push(message); console.log('  \u2717 ' + message); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log('  - ' + f));
    return this.failed === 0;
  }
}

const ROOT = path.join(__dirname, '..', '..');
const CATALOG_SRC = fs.readFileSync(path.join(__dirname, 'TravelHelperCatalog.mjs'), 'utf8');
const TIPS_SRC = fs.readFileSync(path.join(ROOT, 'src', 'views', 'widgets', 'tipsData.mjs'), 'utf8');

/** Drop the ESM keywords so the module can be evaluated as the classic script
 *  the include pipeline ships (same strip the sibling widget tests use). */
function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

/** The draft the app writes for a real, planned trip. */
const DRAFT = {
  activity: 'hiking',
  durationDays: 2,
  distance: 25,
  packWeight: 11,
  intensity: 'moderate',
  crew: 'solo',
  origin: 'Sierra',
  startDate: '2026-07-14',
  dogComing: true,
  sleepMode: 1
};

/**
 * Evaluate a trip-context module against a controlled window.
 *
 * @param {string} src - module source (ESM will be stripped)
 * @param {object} opts - { draft, phase, stored, noSeam, noStorage }
 * @returns {{ ctx: object, api: object }}
 */
function loadContext(src, opts) {
  opts = opts || {};
  const stored = Object.assign({}, opts.stored);
  if (opts.draft !== undefined && opts.draft !== null) {
    // A raw string is a deliberately malformed payload (the JSON.parse guard).
    stored.td_shell_designer_draft = typeof opts.draft === 'string' ? opts.draft : JSON.stringify(opts.draft);
  }
  const win = {
    console: { log() {}, warn() {}, error() {} },
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(stored, k) ? stored[k] : null),
      setItem: () => {},
      removeItem: () => {}
    }
  };
  if (!opts.noSeam) win.tdDraftKey = () => 'td_shell_designer_draft';
  if (opts.noStorage) delete win.localStorage;
  if (opts.phase !== undefined) {
    win.atDeriveTripState = () => {
      if (opts.phaseThrows) throw new Error('state machine unavailable');
      return opts.phase;
    };
  }
  const sandbox = { window: win, console: win.console, Date, Math, JSON, String, Number, Array, Object, isNaN, isFinite, parseInt, parseFloat };
  vm.createContext(sandbox);
  vm.runInContext(stripEsm(src), sandbox, { filename: 'trip-context.mjs' });
  return sandbox;
}

function adviceCtx(opts) {
  const sandbox = loadContext(CATALOG_SRC, opts);
  const api = sandbox.window.TravelHelperCatalog;
  if (!api) throw new Error('catalogue did not publish window.TravelHelperCatalog');
  return { api, ctx: api.resolveHelperContext() };
}

function tipsCtx(opts) {
  const sandbox = loadContext(TIPS_SRC, opts);
  return sandbox.resolveTipsContext();
}

(function run() {
  const t = new Tester();

  // ── 1. The reported defect ───────────────────────────────────────────────
  console.log('\ntrip recognition: a planned trip is a trip (the reported defect)');
  {
    const { ctx } = adviceCtx({ draft: DRAFT, phase: 'pre-deploy' });
    t.assert(ctx.hasTrip === true,
      'a real draft at phase "pre-deploy" is recognised as a trip (the header said "No active trip")');
    t.assert(ctx.phase === 'pre-deploy',
      'the phase itself is preserved — only the trip RECOGNITION changed (got ' + JSON.stringify(ctx.phase) + ')');
    t.assert(ctx.activity === 'hiking', 'the draft\'s activity reaches the context');
    t.assert(ctx.durationDays === 2 && ctx.isOvernight === true,
      'the draft\'s duration reaches the context and marks it an overnighter');
    t.assert(ctx.distance === 25, 'the draft\'s distance reaches the context');
    t.assert(ctx.dogComing === true, 'the draft\'s dog flag reaches the context');
    t.assert(ctx.season === 'summer',
      'a July start date resolves to summer (got ' + JSON.stringify(ctx.season) + ')');
  }

  // ── 2. The phase-derived fallback still stands ───────────────────────────
  console.log('\nfallback: a DEPLOYED trip with no draft is still a trip');
  {
    t.assert(adviceCtx({ phase: 'active' }).ctx.hasTrip === true,
      'an active (deployed) trip with no draft is a trip');
    t.assert(adviceCtx({ phase: 'complete' }).ctx.hasTrip === true,
      'a completed trip with no draft is a trip');
    t.assert(adviceCtx({ phase: 'pre-deploy' }).ctx.hasTrip === false,
      'no draft and not deployed: genuinely no trip (the "No active trip" sentence needs a case that earns it)');
    t.assert(adviceCtx({}).ctx.hasTrip === false,
      'no state machine, no draft: no trip, and no throw');
  }

  // ── 3. Malformed / hostile inputs ────────────────────────────────────────
  console.log('\nrobustness: a broken or absent draft never breaks the panel');
  {
    let threw = null;
    let ctx = null;
    try { ctx = adviceCtx({ draft: '{not json', phase: 'pre-deploy' }).ctx; } catch (e) { threw = e; }
    t.assert(threw === null, 'a malformed draft payload does not throw');
    t.assert(ctx && ctx.hasTrip === false,
      'a malformed draft leaves the phase-derived answer in place (false at pre-deploy)');

    t.assert(adviceCtx({ draft: {}, phase: 'pre-deploy' }).ctx.hasTrip === true,
      'an EMPTY draft object still counts as a trip — same rule as the sibling contexts');
    t.assert(adviceCtx({ draft: DRAFT, noSeam: true }).ctx.hasTrip === false,
      'with no tdDraftKey seam the context degrades instead of guessing a key');
    t.assert(adviceCtx({ draft: DRAFT, noStorage: true }).ctx.hasTrip === false,
      'with no localStorage the context degrades instead of throwing');
    t.assert(adviceCtx({ draft: DRAFT, phase: 'active', phaseThrows: true }).ctx.hasTrip === true,
      'a throwing atDeriveTripState() does not stop the draft from identifying the trip');
  }

  // ── 4. The context actually feeds advice ─────────────────────────────────
  console.log('\nadvice: a recognised trip produces advice, not an empty panel');
  {
    const { api, ctx } = adviceCtx({ draft: DRAFT, phase: 'pre-deploy' });
    const picked = api.pickHelperAdviceForTrip(ctx);
    t.assert(Array.isArray(picked.tips) && picked.tips.length > 0,
      'a planned hiking overnighter yields tips (got ' + (picked.tips || []).length + ')');
    t.assert(Array.isArray(picked.emergency) && picked.emergency.length > 0,
      'the emergency section rides along (got ' + (picked.emergency || []).length + ')');
    const urgentFirst = picked.tips.every((item, i, arr) => i === 0 || (arr[i - 1].priority || 999) <= (item.priority || 999));
    t.assert(urgentFirst, 'tips are ordered by priority (lowest number first)');
  }

  // ── 5. ONE meaning of "a trip" across the app's contexts ─────────────────
  // The invariant that would have caught this: the same fixture must produce
  // the same answer wherever the app asks "does this user have a trip?".
  console.log('\ninvariant: TravelHelperCatalog and tipsData agree on hasTrip');
  {
    const fixtures = [
      { label: 'draft + pre-deploy', opts: { draft: DRAFT, phase: 'pre-deploy' } },
      { label: 'draft + active', opts: { draft: DRAFT, phase: 'active' } },
      { label: 'draft + complete', opts: { draft: DRAFT, phase: 'complete' } },
      { label: 'draft, no state machine', opts: { draft: DRAFT } },
      { label: 'empty draft + pre-deploy', opts: { draft: {}, phase: 'pre-deploy' } },
      { label: 'no draft + pre-deploy', opts: { phase: 'pre-deploy' } },
      { label: 'no draft + active', opts: { phase: 'active' } },
      { label: 'no draft, no state machine', opts: {} }
    ];
    fixtures.forEach((f) => {
      const advice = adviceCtx(f.opts).ctx.hasTrip;
      const tips = tipsCtx(f.opts).hasTrip;
      t.assert(advice === tips,
        f.label + ': advice context hasTrip=' + advice + ' matches tips context hasTrip=' + tips);
    });
  }

  const ok = t.report();
  process.exit(ok ? 0 : 1);
})();
