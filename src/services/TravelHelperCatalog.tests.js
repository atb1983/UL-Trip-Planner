/**
 * TravelHelperCatalog.tests.js — the advice CONTEXT's trip recognition, plus the
 * RECORD contract (covers / tags / coverage of the gear closet).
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
// The coverage oracle: the REAL gear taxonomy, so "every closet subcategory is
// covered" is measured against the closet's own list of subs and not a copy.
const TAX_SRC = fs.readFileSync(path.join(__dirname, 'GearTaxonomy.mjs'), 'utf8');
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
  // The deployed mission result — the app's shared record for a live trip (its
  // `dogComing` is what the Adventure Team roster sets). A context resolver
  // that only reads the DRAFT misses every trip whose dog was set there.
  if (opts.lastApiResult !== undefined) win.lastApiResult = opts.lastApiResult;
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

  // ── 1b. WHERE THE DOG FLAG LIVES (the reported defect) ───────────────────
  // "I have a problem" lost its whole DOG branch: `resolveHelperContext` read
  // `draft.dogComing` and nothing else, so a trip whose dog was set from the
  // deployed mission result (`lastApiResult.dogComing` — what the Adventure
  // Team roster writes) filtered every `applies.dogComing` record out, and
  // `triageLocationAnswers` then hid the location. Measured on the built app
  // before the fix: ctx.dogComing false, 0 dog records, 7 locations offered —
  // no "Dog" — for a trip whose mission result said a dog was coming.
  console.log('\nthe dog flag: one answer from every place the app keeps it');
  {
    const noDog = Object.assign({}, DRAFT);
    delete noDog.dogComing;

    const fromMission = adviceCtx({ draft: noDog, phase: 'active', lastApiResult: { dogComing: true } });
    t.assert(fromMission.ctx.dogComing === true,
      'a dog set on the deployed mission result reaches the context (the DOG branch used to vanish)');
    const missionPool = fromMission.api.pickHelperAdviceForTrip({}, fromMission.ctx);
    const missionRecords = missionPool.tips.concat(missionPool.emergency);
    t.assert(missionRecords.some((r) => (r.applies || {}).dogComing),
      'and the dog records survive the trip filter');
    t.assert(fromMission.api.triageLocationAnswers(missionRecords, 'companionPet') === true,
      'so "Companion pet" is offered in I have a problem \u2014 the reported defect');

    const fromBriefing = adviceCtx({
      draft: noDog, phase: 'active',
      lastApiResult: { briefing: { group: { dogComing: true } } }
    });
    t.assert(fromBriefing.ctx.dogComing === true,
      'the briefing group\'s flag counts too (that is the field the trip card renders)');

    const fromAlias = adviceCtx({ draft: Object.assign({}, noDog, { hasDog: true }), phase: 'active' });
    t.assert(fromAlias.ctx.dogComing === true,
      'an older draft spelling (`hasDog`) is still a dog');

    const fromPetCount = adviceCtx({ draft: Object.assign({}, noDog, { petCount: 1 }), phase: 'active' });
    t.assert(fromPetCount.ctx.dogComing === true, '`petCount: 1` is a dog as well');

    const fromString = adviceCtx({ draft: Object.assign({}, noDog, { dogComing: 'true' }), phase: 'active' });
    t.assert(fromString.ctx.dogComing === true, 'the string form the RPC echoes back still counts');

    // THE PACK IS EVIDENCE (user report: "the trip has an active pet, but here it
    // is still not showing the triage for pets"). No flag anywhere, but the pack
    // carries the pet's own kit: the Companion category is the taxonomy's word
    // for exactly that, and the name fallback catches a hand-added row.
    const fromPack = adviceCtx({
      draft: Object.assign({}, noDog, {
        totalList: [{ name: 'Dog Collapsible Bowl', category: 'Companion \uD83D\uDC15', weight: 35 }]
      }),
      phase: 'active'
    });
    t.assert(fromPack.ctx.dogComing === true,
      'a pack carrying the pet\u2019s own gear is a pet on the trip (the flag is not the only evidence)');
    const fromNamed = adviceCtx({
      draft: Object.assign({}, noDog, { totalList: [{ name: 'Dog Fleece Jacket', category: 'Other' }] }),
      phase: 'active'
    });
    t.assert(fromNamed.ctx.dogComing === true,
      'and a row named as the dog\u2019s counts even with a sloppy category');
    const humanPack = adviceCtx({
      draft: Object.assign({}, noDog, { totalList: [{ name: 'Down Quilt', category: 'Sleep' }] }),
      phase: 'active'
    });
    t.assert(humanPack.ctx.dogComing === false, 'a human-only pack is still NO pet');

    const none = adviceCtx({ draft: noDog, phase: 'active' });
    t.assert(none.ctx.dogComing === false,
      'no flag anywhere is still NO dog \u2014 the hiding stays data-driven, not defaulted on');
    t.assert(none.api.triageLocationAnswers(
      none.api.pickHelperAdviceForTrip({}, none.ctx).tips
        .concat(none.api.pickHelperAdviceForTrip({}, none.ctx).emergency), 'companionPet') === false,
      'and "Companion pet" is not offered to that reader');
  }

  // ── 1c. THE STORES THE APP WRITES NOW ────────────────────────────────────
  // User report: "still not able to show me pet categories when I'm bringing a
  // pet". Every source group 1b reads is a FLAG written at one moment (deploy
  // params, mission result, briefing group) or a draft list the gear pipeline
  // no longer writes. The pet itself lives on the Adventure Team roster and its
  // gear on the checklist, so a trip with both answered "no pet" here.
  console.log('\nthe pet in the stores, not only the flags');
  {
    const ROSTER = JSON.stringify([{ memberId: 'pet-1', name: 'Rex', emoji: '\uD83D\uDC15', isActive: true }]);
    const noDog = Object.assign({}, DRAFT);
    delete noDog.dogComing;
    const noCrew = Object.assign({}, noDog, { crew: '' });

    const roster = adviceCtx({
      draft: noCrew, phase: 'active',
      stored: { crew_partners_list: ROSTER }
    });
    t.assert(roster.ctx.dogComing === true,
      'an active pet on the Adventure Team roster is a pet on the trip');
    const rosterPool = roster.api.pickHelperAdviceForTrip({}, roster.ctx);
    t.assert(roster.api.triageLocationAnswers(
      rosterPool.tips.concat(rosterPool.emergency), 'companionPet') === true,
      'so "Companion pet" is offered in I have a problem for the roster\u2019s pet');

    // The trip\u2019s OWN crew statement still decides whether that pet travels.
    const solo = adviceCtx({
      draft: Object.assign({}, noDog, { crew: 'solo' }), phase: 'active',
      stored: { crew_partners_list: ROSTER }
    });
    t.assert(solo.ctx.dogComing === false,
      'a SOLO trip keeps the roster\u2019s pet at home (the roster alone is not the trip)');
    const otherCrew = adviceCtx({
      draft: Object.assign({}, noDog, { crew: 'person-2' }), phase: 'active',
      stored: { crew_partners_list: ROSTER }
    });
    t.assert(otherCrew.ctx.dogComing === false,
      'and a trip whose crew names someone else does not carry the pet either');

    const pack = adviceCtx({
      draft: noDog, phase: 'active',
      stored: { td_gear_checklist: JSON.stringify({ 'Dog Sleeping Pad': true }) }
    });
    t.assert(pack.ctx.dogComing === true,
      'a checklist row for the pet\u2019s gear is the pet travelling');

    const ghosts = adviceCtx({
      draft: noDog, phase: 'active',
      stored: { td_gear_packed_missing: JSON.stringify({ 'Trail Bowl': { cat: 'Companion \uD83D\uDC15', sub: 'Dog Gear' } }) }
    });
    t.assert(ghosts.ctx.dogComing === true,
      'a packed placeholder FILED under Companion counts, whatever it is called');

    const human = adviceCtx({
      draft: noDog, phase: 'active',
      stored: { td_gear_checklist: JSON.stringify({ 'Down Quilt': true, 'Rain Shell': true }) }
    });
    t.assert(human.ctx.dogComing === false,
      'a human-only pack is still NO pet \u2014 the evidence is read, not defaulted on');

    // No draft at all: the roster and the pack are all there is.
    const noDraft = adviceCtx({
      phase: 'active', noSeam: true,
      stored: { crew_partners_list: ROSTER }
    });
    t.assert(noDraft.ctx.dogComing === true,
      'a trip with no draft still finds the pet on the roster');

    // A stale `false` cannot cancel a `true` (the contract helperDogComing states).
    const staleFalse = adviceCtx({
      draft: noDog, phase: 'active',
      lastApiResult: { dogComing: true, weather: { current: { temp: 12 } }, missionParams: { dogComing: false } }
    });
    t.assert(staleFalse.ctx.dogComing === true,
      'a stale missionParams false cannot cancel the mission result\u2019s true');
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

  // ── 4b. "All advice" is a real second list ──────────────────────────────
  // The panel's scope pill was decorative: both choices read the trip picker,
  // so "All advice" and "For this trip" showed the same 161 records (audit
  // 2026-10-17). The two scopes are two SOURCES: the gated picker and the whole
  // catalogue. A test of the picker alone cannot see that difference.
  console.log('\nadvice: pickAllHelperAdvice is the whole catalogue, ungated');
  {
    const { api, ctx } = adviceCtx({ draft: DRAFT, phase: 'active' });
    const all = api.pickAllHelperAdvice();
    const trip = api.pickHelperAdviceForTrip(ctx);
    const total = all.tips.length + all.emergency.length;
    t.assert(total === api.HELPER_ITEMS.length,
      'every catalogue record is present exactly once (' + total + ' of ' + api.HELPER_ITEMS.length + ')');
    const byId = {};
    all.tips.concat(all.emergency).forEach((r) => { byId[r.id] = (byId[r.id] || 0) + 1; });
    const dupes = Object.keys(byId).filter((id) => byId[id] > 1);
    t.assert(dupes.length === 0, 'no record appears in both sections (dupes: ' + (dupes.join(', ') || 'none') + ')');
    const tripIds = trip.tips.concat(trip.emergency).map((r) => r.id);
    const missing = tripIds.filter((id) => !byId[id]);
    t.assert(missing.length === 0,
      'the trip set is a SUBSET of it (' + missing.length + ' missing) — the parent list cannot lose a record the child shows');
    t.assert(total > tripIds.length,
      'and it is STRICTLY larger on a real trip (' + total + ' vs ' + tripIds.length + '), so the pill changes what is on screen');
    const sos = all.emergency.every((r) => r.escalate && r.escalate.sos);
    const noSos = all.tips.every((r) => !(r.escalate && r.escalate.sos));
    t.assert(sos && noSos, 'both scopes split emergency from tips by the same SOS rule');
    const ordered = all.tips.every((item, i, arr) => i === 0 || (arr[i - 1].priority || 999) <= (item.priority || 999));
    t.assert(ordered, 'and both order by priority, lowest first');
    // It takes NO context: the second scope exists because the trip's own
    // conditions excluded records, so re-applying them would rebuild the very
    // list it is meant to widen.
    t.assert(api.pickAllHelperAdvice.length === 0,
      'it takes no context — ungated by construction, not by argument');
    // Every category the pill row can draw has at least one record here, so the
    // category row under "All advice" cannot offer a pill that reaches nothing.
    const list = all.tips.concat(all.emergency);
    const cats = api.HELPER_CATEGORIES.filter((c) => !list.some((r) => r.category === c));
    t.assert(cats.length === 0, 'every category has a record in the all-list (empty: ' + (cats.join(', ') || 'none') + ')');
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

  // ── 6. The record contract ──────────────────────────────────────────────
  // The catalogue is DATA the panel, the widget and the issue chips all read,
  // so its shape is a contract and not a style choice. These assertions are the
  // gate behind spec §14's promise ("advice reaches the whole pack"): the
  // `covers` token each record carries is checked against the REAL taxonomy, so
  // a subcategory can never be silently uncovered while the copy claims
  // otherwise.
  console.log('\nrecord contract: shape, tags from the vocabulary, every closet sub covered');
  {
    const cat = adviceCtx({ draft: DRAFT, phase: 'pre-deploy' }).api;
    const items = cat.HELPER_ITEMS;
    const tags = cat.HELPER_TAGS;
    const issues = cat.HELPER_ISSUES;
    t.assert(Array.isArray(items) && items.length >= 77,
      'precondition: the catalogue publishes its records (got ' + (items ? items.length : 0) + ')');
    t.assert(Array.isArray(tags) && tags.length > 0, 'precondition: the tag vocabulary is published');
    t.assert(Array.isArray(issues) && issues.length > 0, 'precondition: the issue chips are published');

    // Unique ids.
    const seenIds = {};
    const dupeIds = [];
    items.forEach((r) => { if (seenIds[r.id]) dupeIds.push(r.id); seenIds[r.id] = 1; });
    t.assert(dupeIds.length === 0, 'record ids are unique (duplicates: ' + (dupeIds.join(', ') || 'none') + ')');

    // Shape: every text field is an { en, es } pair, both non-empty.
    const shapeBad = [];
    const pairBad = [];
    items.forEach((r) => {
      if (!r.id || !r.category) shapeBad.push(r.id || '(no id)');
      if (!Array.isArray(r.steps)) shapeBad.push(r.id + ' steps');
      if (!r.escalate || typeof r.escalate.sos !== 'boolean') shapeBad.push(r.id + ' escalate.sos');
      if (!r.escalate || !r.escalate.note) shapeBad.push(r.id + ' escalate.note');
      if (!r.emoji || r.emoji.indexOf('\uFFFD') >= 0) shapeBad.push(r.id + ' emoji');
      if (!r.covers || !r.covers.length) shapeBad.push(r.id + ' covers');
      if (!Array.isArray(r.tags)) shapeBad.push(r.id + ' tags');
      [['title', r.title], ['summary', r.summary]]
        .concat(r.steps.map((s, i) => ['steps[' + i + ']', s]))
        .forEach(([label, pair]) => {
          if (!pair || !pair.en || !pair.es) pairBad.push(r.id + ' ' + label);
        });
      // The escalation note may be EMPTY (both locales) — 53 records ship that
      // way because nothing renders the note today. What must never happen is a
      // HALF-translated one: a note that exists in English only.
      const note = r.escalate && r.escalate.note;
      if (!note || typeof note.en !== 'string' || typeof note.es !== 'string') pairBad.push(r.id + ' escalate.note');
      else if (!!note.en !== !!note.es) pairBad.push(r.id + ' escalate.note (one locale only)');
    });
    t.assert(shapeBad.length === 0, 'every record carries id/category/steps/escalate/emoji/covers/tags (bad: ' + (shapeBad.join(', ') || 'none') + ')');
    t.assert(pairBad.length === 0,
      'every user-facing string is an EN + ES pair, neither empty (bad: ' + (pairBad.slice(0, 5).join(', ') || 'none') + ')');

    // Tags come from the frozen vocabulary — a typo'd tag is a record the chip
    // row can never reach, which looks exactly like "no advice for that".
    const badTags = [];
    items.forEach((r) => (r.tags || []).forEach((tag) => { if (tags.indexOf(tag) < 0) badTags.push(r.id + ' -> ' + tag); }));
    t.assert(badTags.length === 0, 'every tag is in the vocabulary (bad: ' + (badTags.join(', ') || 'none') + ')');

    // Covers resolve in the REAL taxonomy and every sub is covered twice.
    const subKeys = [];
    const taxSandbox = { console: { log() {}, warn() {}, error() {} }, Object, Array, Math, String, Number, JSON, isNaN };
    vm.createContext(taxSandbox);
    vm.runInContext(stripEsm(TAX_SRC) + '\nglobalThis.__tax = GearTaxonomy;', taxSandbox, { filename: 'GearTaxonomy.mjs' });
    const tax = taxSandbox.__tax;
    t.assert(!!tax && !!tax.CATEGORIES, 'precondition: the gear taxonomy loads for the coverage check');
    Object.keys(tax.CATEGORIES).forEach((c) => {
      (tax.CATEGORIES[c].subs || []).forEach((s) => subKeys.push(c + '>' + s));
    });
    t.assert(subKeys.length === 34, 'the taxonomy publishes its 34 subs (got ' + subKeys.length + ')');

    const coverage = {};
    subKeys.forEach((k) => { coverage[k] = 0; });
    const unknownCovers = [];
    items.forEach((r) => (r.covers || []).forEach((tok) => {
      if (coverage[tok] === undefined) unknownCovers.push(r.id + ' -> ' + tok);
      else coverage[tok]++;
    }));
    t.assert(unknownCovers.length === 0,
      'every covers token is a real `Category>Sub` (unknown: ' + (unknownCovers.join(', ') || 'none') + ')');
    const thin = subKeys.filter((k) => coverage[k] < 2);
    t.assert(thin.length === 0,
      'every closet subcategory is covered by at least TWO records (thin: ' + (thin.map((k) => k + '=' + coverage[k]).join(', ') || 'none') + ')');

    // Every chip must reach something, or pressing it shows an empty panel.
    const deadChips = issues.filter((i) => !items.some((r) => cat.helperAdviceMatchesIssue(r, i.id)));
    t.assert(deadChips.length === 0,
      'every issue chip matches at least one record (dead: ' + (deadChips.map((i) => i.id).join(', ') || 'none') + ')');
    // And the urgency toggle must have something to show.
    t.assert(items.some((r) => cat.helperAdviceIsUrgent(r)),
      'the urgency toggle has at least one record that asks for the SOS flow');

    // `applies` keys are the ones the engine implements — declared as data next
    // to the engine, and each one PROVEN below to be read by a branch.
    const supported = cat.HELPER_APPLIES_KEYS;
    t.assert(Array.isArray(supported) && supported.length >= 10,
      'the engine declares its predicate keys (got ' + (supported ? supported.length : 0) + ')');
    const badKeys = [];
    items.forEach((r) => Object.keys(r.applies || {}).forEach((k) => { if (supported.indexOf(k) < 0) badKeys.push(r.id + ' -> ' + k); }));
    t.assert(badKeys.length === 0,
      'no record carries an unsupported applies key (bad: ' + (badKeys.join(', ') || 'none') + ')');

    // One probe per declared key: the passing context must keep the record and
    // the failing one must drop it. A key with no branch fails BOTH halves, so
    // "silently ignored config" cannot come back.
    const PROBES = [
      { key: 'rain', value: true, pass: { rain: true }, fail: { rain: false } },
      { key: 'wind', value: true, pass: { wind: true }, fail: { wind: false } },
      { key: 'cold', value: 5, pass: { cold: 0 }, fail: { cold: 20 } },
      { key: 'heat', value: 25, pass: { heat: 30 }, fail: { heat: 10 } },
      { key: 'overnight', value: true, pass: { overnight: true }, fail: { overnight: false } },
      // The REAL context form: the label the Trip Designer stores, lower-cased
      // whole. `['hike']` against 'hiking 🏔️' is the case that was dead before
      // the activity table (the string does not contain 'hike').
      { key: 'activity', value: ['hike'], pass: { activity: 'hiking 🏔️' }, fail: { activity: 'biking 🚵' } },
      { key: 'storm', value: true, pass: { storm: true }, fail: { storm: false } },
      { key: 'phase', value: 'active', pass: { phase: 'active' }, fail: { phase: 'pre-deploy' } },
      { key: 'dogComing', value: true, pass: { dogComing: true }, fail: { dogComing: false } },
      { key: 'days', value: 2, pass: { durationDays: 5 }, fail: { durationDays: 1 } }
    ];
    PROBES.forEach((p) => {
      const rec = { applies: {} };
      rec.applies[p.key] = p.value;
      t.assert(cat.helperAdviceApplies(rec, p.pass) === true,
        'applies.' + p.key + ' keeps a record when the context satisfies it');
      t.assert(cat.helperAdviceApplies(rec, p.fail) === false,
        'applies.' + p.key + ' DROPS a record when the context does not (the key is really read)');
    });
    t.assert(PROBES.length === supported.length,
      'every declared predicate key has a probe (' + PROBES.length + ' of ' + supported.length + ')');

    // A record with no `applies` at all is "always relevant", which is what the
    // many `applies: {}` records mean — not a filter that never fires.
    t.assert(cat.helperAdviceApplies({ applies: {} }, {}) === true,
      'an empty applies object means always relevant');

    // The activity vocabulary, spelled out: the seven records that declare
    // ['hike'] must fire on the label the app actually stores.
    t.assert(cat.helperActivityMatches(['hike'], 'Hiking 🏔️') === true,
      "'Hiking 🏔️' satisfies a record declaring ['hike'] (the case that was dead)");
    t.assert(cat.helperActivityMatches(['hike'], 'hiking') === true, 'the bare gerund matches too');
    t.assert(cat.helperActivityMatches(['hike'], 'biking 🚵') === false, 'and a different sport does not');
    t.assert(cat.helperActivityMatches(['hike'], '') === false, 'no activity at all matches nothing');
    t.assert(cat.helperActivityMatches(['hike'], ['hiking']) === true, 'an ARRAY of labels is accepted');
    t.assert(cat.helperActivityMatches([], 'anything') === true, 'an empty record list means no filter');
    t.assert(cat.helperActivityMatches(['paraglide'], 'paragliding') === true,
      'a word the table does not know still matches by literal substring');
    const hikeRecords = items.filter((r) => (r.applies && r.applies.activity || []).indexOf('hike') >= 0);
    // A context that satisfies EVERY declared predicate, so this probe measures
    // the activity matcher alone. Passing only `activity` used to be enough when
    // every activity record was unconditional; the activity tranches now also
    // gate on rain / cold / days, and a probe that ignored those was failing on
    // the OTHER predicate rather than on the activity one.
    const SATISFYING = {
      activity: 'hiking 🏔️', rain: true, storm: true, overnight: true,
      dogComing: true, phase: 'active', days: 5, durationDays: 5,
      cold: 0, heat: 30, wind: { min: 0 }
    };
    t.assert(hikeRecords.length > 0 && hikeRecords.every((r) => cat.helperAdviceApplies(r, SATISFYING)),
      'every hike record fires for a hiking trip (' + hikeRecords.length + ')');
    // And the negative half: a hike-only record must stay out of a cycling trip.
    // (Records declaring BOTH stems — a guard dog meets a bike rider and a
    // hiker alike — legitimately fire for both, so they are asserted separately.)
    const bikeAway = Object.assign({}, SATISFYING, { activity: 'Cycling \u{1F6B4}' });
    const hikeOnly = hikeRecords.filter((r) => ((r.applies && r.applies.activity) || []).indexOf('bike') < 0);
    t.assert(hikeOnly.length > 0 && hikeOnly.every((r) => cat.helperAdviceApplies(r, bikeAway) === false),
      'and no hike-ONLY record fires for a cycling trip (' + hikeOnly.length + ' checked)');
    const hikeAndBike = hikeRecords.filter((r) => ((r.applies && r.applies.activity) || []).indexOf('bike') >= 0);
    t.assert(hikeAndBike.length > 0 && hikeAndBike.every((r) => cat.helperAdviceApplies(r, bikeAway)),
      'while a record declaring BOTH stems fires for both trips (' + hikeAndBike.length + ')');
    const runRecords = items.filter((r) => (r.applies && r.applies.activity || []).indexOf('run') >= 0);
    t.assert(runRecords.length > 0 && runRecords.every((r) => cat.helperAdviceApplies(r, Object.assign({}, SATISFYING, { activity: 'Running \u{1F3C3}' }))),
      'every run record fires for a running trip (' + runRecords.length + ')');
    const runOnly = items.filter((r) => {
      const a = (r.applies && r.applies.activity) || [];
      return a.indexOf('run') >= 0 && a.indexOf('hike') < 0;
    });
    t.assert(runOnly.length > 0 && runOnly.every((r) => cat.helperAdviceApplies(r, SATISFYING) === false),
      'and a run-ONLY record does not fire for a hiking trip — the stems are separate declarations');
    t.assert(runOnly.every((r) => cat.helperAdviceApplies(r, Object.assign({}, SATISFYING, { activity: 'Running \u{1F3C3}' }))),
      'while every one of them does fire for a running trip');
    const bothStems = items.filter((r) => {
      const a = (r.applies && r.applies.activity) || [];
      return a.indexOf('run') >= 0 && a.indexOf('hike') >= 0;
    });
    t.assert(bothStems.length > 0 && bothStems.every((r) => cat.helperAdviceApplies(r, SATISFYING)
      && cat.helperAdviceApplies(r, Object.assign({}, SATISFYING, { activity: 'Running \u{1F3C3}' }))),
      'and a record declaring BOTH stems fires for both trips (' + bothStems.length + ')');
    const walkRecords = items.filter((r) => (r.applies && r.applies.activity || []).indexOf('walk') >= 0);
    t.assert(walkRecords.length > 0 && walkRecords.every((r) => cat.helperAdviceApplies(r, Object.assign({}, SATISFYING, { activity: 'Walking \u{1F6B6}' }))),
      'every walk record fires for a walking trip (' + walkRecords.length + ')');

    // The catalogue is offline by construction, declared ONCE.
    t.assert(cat.offline === true, 'the catalogue declares itself offline (spec §6.1)');
    t.assert(items.every((r) => r.warnings === undefined),
      'no record carries the retired `warnings` field (nothing renders a per-record caveat)');
  }

  // ── 7. The triage tree (spec §15.4) ──────────────────────────────────────
  // The assistant asks WHERE → WHAT → HOW BAD and then points at a record. That
  // makes the tree a pointer table into HELPER_ITEMS, so the one failure mode
  // that matters is a pointer to nothing: a leaf naming a record id that was
  // renamed, deleted, or never existed renders an answer step with no advice,
  // which looks exactly like "the catalogue has no advice for this trip".
  console.log('\ntriage tree: every leaf points at a real record, and resolution fails closed');
  {
    const cat = adviceCtx({ draft: DRAFT, phase: 'pre-deploy' }).api;
    const items = cat.HELPER_ITEMS;
    const tree = cat.HELPER_TRIAGE;
    const byId = {};
    items.forEach((r) => { byId[r.id] = r; });
    t.assert(Array.isArray(tree) && tree.length >= 8,
      'precondition: the catalogue publishes the triage tree (' + (tree ? tree.length : 0) + ' locations)');

    const shapeBad = [];
    const deadLeaves = [];
    const locIds = {};
    tree.forEach((loc) => {
      if (!loc.id || locIds[loc.id]) shapeBad.push('location ' + (loc.id || '(no id)'));
      else locIds[loc.id] = 1;
      if (!loc.emoji || loc.emoji.indexOf('\uFFFD') >= 0) shapeBad.push(loc.id + ' emoji');
      if (!Array.isArray(loc.symptoms) || loc.symptoms.length < 2) shapeBad.push(loc.id + ' symptoms');
      (loc.symptoms || []).forEach((sym) => {
        const note = (list, label) => {
          if (!Array.isArray(list) || !list.length) { deadLeaves.push(loc.id + '/' + sym.id + label + ' (empty)'); return; }
          list.forEach((id) => { if (!byId[id]) deadLeaves.push(loc.id + '/' + sym.id + label + ' -> ' + id); });
        };
        note(sym.records, ' records');
        // A declared severity must have its own ordered list, or "how bad is it"
        // asks a question whose answer is the same for every option.
        (sym.severity || []).forEach((sev) => note(sym.bySeverity && sym.bySeverity[sev], ' bySeverity.' + sev));
        Object.keys(sym.bySeverity || {}).forEach((sev) => {
          if ((sym.severity || []).indexOf(sev) < 0) deadLeaves.push(loc.id + '/' + sym.id + ' bySeverity.' + sev + ' is not declared');
        });
      });
    });
    t.assert(shapeBad.length === 0, 'every location carries an id, a glyph and at least two symptoms (bad: ' + (shapeBad.join(', ') || 'none') + ')');
    t.assert(deadLeaves.length === 0, 'every leaf names a real record (bad: ' + (deadLeaves.slice(0, 5).join(', ') || 'none') + ')');

    // Every QUESTION carries a glyph too (user request 2026-10-18: step one had
    // icons and steps two and three were bare words). The map is keyed by
    // location, so the same symptom id may read differently in two branches.
    const glyphless = [];
    tree.forEach((loc) => {
      (loc.symptoms || []).forEach((sym) => {
        if (!cat.triageSymptomEmoji(loc.id, sym.id)) glyphless.push(loc.id + '/' + sym.id);
        (sym.severity || []).forEach((sev) => {
          if (!cat.triageSeverityEmoji(sev)) glyphless.push('severity ' + sev);
        });
      });
    });
    t.assert(glyphless.length === 0,
      'every triage question carries a glyph (missing: ' + (glyphless.slice(0, 6).join(', ') || 'none') + ')');
    t.assert(cat.triageSymptomEmoji('camp', 'wind') !== cat.triageSymptomEmoji('storm', 'wind'),
      'the glyph is keyed by location: a tent wind and a storm wind are not the same picture');
    t.assert(cat.triageSymptomEmoji('nope', 'nope') === '' && cat.triageSeverityEmoji('nope') === '',
      'an unknown id resolves to no glyph (the option renders without one)');

    // Resolution: severity re-orders the answer, it does not change what exists.
    const bleedHeavy = cat.triageLeafIds('head', 'bleeding', 'heavy');
    const bleedTrickle = cat.triageLeafIds('head', 'bleeding', 'trickle');
    t.assert(bleedHeavy.length > 0 && bleedHeavy[0] === 'advice-emergency-sos',
      'heavy bleeding puts the SOS record FIRST');
    t.assert(bleedTrickle.length > 0 && bleedTrickle[0] !== bleedHeavy[0],
      'a trickle leads with the field-wound record instead — the severity really changes the order');
    t.assert(cat.triageLeafIds('head', 'bleeding').length > 0,
      'a leaf with a severity map still answers when none is named');
    t.assert(cat.triageLeafIds('head', 'nope').length === 0, 'an unknown symptom resolves to nothing (fail closed)');
    t.assert(cat.triageLeafIds('nope', 'bleeding').length === 0, 'an unknown location resolves to nothing');
    t.assert(cat.triageLeafIds('companionPet', 'bleeding').length === 0,
      "a symptom that belongs to ANOTHER location does not resolve (no cross-location guessing)");
    t.assert(cat.triageSymptom('head', 'bleeding') !== null && cat.triageSymptom('head', 'lost') === null,
      'the symptom lookup is scoped to its location');

    // triageMatch is a SUBSET of the trip's own list: a record the trip's
    // conditions excluded is not an error, it is an honest smaller answer.
    const all = items.slice();
    const matched = cat.triageMatch(all, { location: 'head', symptom: 'bleeding', severity: 'heavy' });
    t.assert(matched.length === bleedHeavy.length && matched[0].id === bleedHeavy[0],
      'triageMatch returns the leaf in order when every record is available');
    const petOnly = cat.triageMatch(items.filter((r) => (r.applies || {}).dogComing), { location: 'companionPet', symptom: 'vomit' });
    t.assert(petOnly.length === 1 && petOnly[0].id === 'advice-animal-dog-vomit',
      'and only what the trip carries when the rest is filtered out');
    t.assert(cat.triageMatch([], { location: 'head', symptom: 'bleeding' }).length === 0,
      'an empty record list answers with nothing — the caller says so, it does not invent advice');
    t.assert(cat.triageMatch(all, { location: '', symptom: '', severity: '' }).length === 0,
      'an unanswered path matches nothing');

    // The first question must not offer a dead end: a location no record can
    // answer is not reachable from the panel. `dogComing: false` is passed
    // EXPLICITLY because the fixture draft has a dog in it (the merge in
    // pickHelperAdviceForTrip wins over the stored draft).
    const solo = cat.pickHelperAdviceForTrip({}, { hasTrip: true, phase: 'active', dogComing: false });
    const pool = solo.tips.concat(solo.emergency);
    const answerable = tree.filter((l) => cat.triageLocationAnswers(pool, l.id)).map((l) => l.id);
    t.assert(answerable.indexOf('head') >= 0 && answerable.indexOf('water') >= 0,
      'head and water are answerable on a plain active trip');
    t.assert(answerable.indexOf('companionPet') < 0,
      'and "Companion pet" is NOT offered on a trip with no pet (no dead-end first question)');
    const withDog = cat.pickHelperAdviceForTrip({}, { hasTrip: true, phase: 'active', dogComing: true });
    t.assert(cat.triageLocationAnswers(withDog.tips.concat(withDog.emergency), 'companionPet') === true,
      'it IS offered once the dog records are in the list — the hiding is data-driven, not hardcoded');
    t.assert(cat.triageLocationAnswers(pool, 'nope') === false, 'an unknown location answers nothing');

    // THE PET BRANCH'S OWN COVERAGE (user reports 2026-10-17 and 2026-10-18:
    // "I have a problem is missing the issues related with the dog", then "we
    // are missing issues with the companion pet"). Two failures sat behind the
    // first sentence, and both are asserted here:
    //  a) the location could disappear entirely (see group 1b — the flag);
    //  b) even when it appeared, it offered 5 answers while the catalogue held
    //     records for a dog's diarrhoea, ticks, quills and a distressed night,
    //     reachable from NO question at all (11 of 16 dog records were orphans).
    // The second sentence is why the branch is now ONE location under the pet's
    // name instead of a placeholder beside a "Dog" duplicate.
    const petTree = tree.filter((l) => l.id === 'companionPet')[0];
    const petSyms = (petTree && petTree.symptoms || []).map((s) => s.id);
    ['vomit', 'diarrhea', 'wound', 'lame', 'tick', 'night', 'separated', 'hot', 'paws']
      .forEach((id) => t.assert(petSyms.indexOf(id) >= 0,
        'the companion-pet branch asks about ' + id));
    t.assert(petSyms.length >= 8,
      'and it is not the one-question placeholder it shipped as (' + petSyms.length + ' questions)');
    t.assert(tree.filter((l) => l.id === 'dog').length === 0,
      'there is no second "Dog" entry duplicating the pet branch');
    t.assert((tree.filter((l) => l.id === 'camp')[0].symptoms || []).some((s) => s.id === 'animal'),
      'and camp asks what got into the food \u2014 the home the wildlife-in-camp records were missing');

    // The same review, for the rest of the tree: the records a first-responder
    // question was missing entirely.
    t.assert(cat.triageLeafIds('nav', 'signal').indexOf('advice-emergency-phone-signal') >= 0,
      'nav asks about having no signal \u2014 there was no question for the SOS-adjacent records');
    t.assert(cat.triageLeafIds('nav', 'separated').indexOf('advice-emergency-party-separation') >= 0,
      'and about a party that came apart');
    t.assert(cat.triageLeafIds('camp', 'cold').indexOf('advice-cold-tent-insulation') >= 0,
      'camp asks about freezing in the tent (the sleeping-system records were unreachable)');
    t.assert(cat.triageLeafIds('head', 'headache').indexOf('activity-hike-altitude-headache') >= 0,
      'the headache question knows about altitude');
    t.assert(cat.triageLeafIds('head', 'confused').indexOf('activity-hike-heat-stroke') >= 0,
      'and confusion leads with heat stroke');

    // Every dog-specific advice record the catalogue ships is now reachable:
    // the reader arrives at it by answering a question, not by typing its title.
    const dogReachable = {};
    (petTree && petTree.symptoms || []).forEach((sym) => {
      cat.triageLeafIds('companionPet', sym.id).forEach((id) => { dogReachable[id] = 1; });
    });
    const orphanDog = items.filter((r) => /^advice-animal-dog-/.test(r.id)).filter((r) => !dogReachable[r.id]);
    t.assert(orphanDog.length === 0,
      'every dog advice record has a question that reaches it (orphans: ' + (orphanDog.map((r) => r.id).join(', ') || 'none') + ')');

    // EVERY dog leaf points at dog-gated advice. This is what keeps the hiding
    // data-driven: `triageLocationAnswers` offers "Dog" only when the trip's own
    // records answer it, so one human record (a cut, a shortage) inside this
    // branch would put a "Dog" button in front of a reader with no dog — whose
    // every symptom then says the catalogue has nothing for it.
    const dogHumanLeak = [];
    (petTree && petTree.symptoms || []).forEach((sym) => {
      cat.triageLeafIds('companionPet', sym.id).forEach((id) => {
        const rec = byId[id];
        if (!rec) return;
        if (!(rec.applies || {}).dogComing) dogHumanLeak.push(sym.id + ' -> ' + id);
      });
    });
    t.assert(dogHumanLeak.length === 0,
      'no dog leaf points at human-only advice (bad: ' + (dogHumanLeak.join(', ') || 'none') + ')');

    // CATS AND SMALL PETS (user request 2026-10: "add a matching expedition /
    // emergency card for cats and small pets alongside the dog records"). The
    // pet branch was a dog branch: a cat, a rabbit or a guinea pig got the dog's
    // cards and nothing about the things that kill THEM. These five are the
    // difference, and the contract each one has to keep is pinned here.
    const petCards = ['advice-animal-cat-blocked', 'advice-animal-cat-not-eating',
      'advice-animal-cat-lost', 'advice-animal-smallpet-stasis', 'advice-animal-smallpet-heat'];
    petCards.forEach((id) => t.assert(!!byId[id], 'the catalogue carries ' + id));
    t.assert(petCards.every((id) => (byId[id].applies || {}).dogComing === true),
      'every cat / small-pet card is gated on the trip carrying a pet (never shown to a pet-less trip)');
    // The app has no species field, so these cannot be hidden on a dog trip —
    // their QUESTION names the animal instead. What they must never do is claim
    // dog gear as their coverage: a cat card filed under `Companion>Dog Gear` is
    // the conflation the tranche exists to end.
    t.assert(petCards.every((id) => (byId[id].covers || []).indexOf('Companion>Dog Gear') < 0),
      'and none of them claims to be covered by dog gear');
    t.assert(petCards.every((id) => (byId[id].tags || []).some((tag) => tag === 'cat' || tag === 'smallpet')),
      'each is tagged with the animal it is for, so a search for "cat" reaches it');
    t.assert(cat.HELPER_ISSUES.some((i) => i.id === 'pet' && i.tags.indexOf('cat') >= 0),
      'and the pet chip reaches them (a record no chip can match is invisible)');
    ['catBlocked', 'catEating', 'catLost', 'stasis', 'smallHot'].forEach((sym) => {
      const ids = cat.triageLeafIds('companionPet', sym);
      t.assert(ids.length > 0 && ids.every((id) => petCards.indexOf(id) >= 0),
        'the ' + sym + ' question answers with a cat / small-pet card (' + (ids.join(', ') || 'none') + ')');
      t.assert(petSyms.indexOf(sym) >= 0,
        'and it is asked in the companion-pet branch');
    });
    // The SAME reachability rule the dog cards keep: a card nothing can reach is
    // a card nobody reads. `dogReachable` is built from every pet leaf, so a
    // rename that orphans one of these fails here rather than in the UI.
    const orphanPet = petCards.filter((id) => !dogReachable[id]);
    t.assert(orphanPet.length === 0,
      'every cat / small-pet card is reachable from a pet question (orphans: ' + (orphanPet.join(', ') || 'none') + ')');
    // And the two that are genuinely emergencies lead with SOS, like the dog's.
    t.assert(byId['advice-animal-cat-blocked'].escalate.sos === true
      && byId['advice-animal-smallpet-stasis'].escalate.sos === true,
      'a blocked bladder and gut stasis both escalate to SOS \u2014 they are counted in hours');
    t.assert(cat.triageLeafIds('companionPet', 'catLost').indexOf('advice-animal-dog-separated') < 0,
      'a lost cat is NOT answered by the dog-separation card (chasing a scared cat is the wrong technique)');

    // "Bitten by a dog" is about the HIKER, so it must not be gated on owning a
    // dog: the gate meant a bitten reader without a dog was never shown it.
    const dogBite = items.filter((r) => r.id === 'activity-wildlife-dog-attack')[0];
    t.assert(!!dogBite, 'the dog-bite record exists');
    t.assert(!(dogBite.applies || {}).dogComing,
      'and it is not gated on bringing a dog (the bite is the hiker\'s)');
    t.assert(pool.some((r) => r.id === 'activity-wildlife-dog-attack'),
      'so a trip with no dog carries it — and the bite/sting leaf can answer with it');
    t.assert(cat.triageLeafIds('limbs', 'bite').indexOf('activity-wildlife-dog-attack') >= 0,
      'the limb bite/sting question reaches it');
    t.assert(cat.triageLeafIds('limbs', 'cramp').indexOf('advice-injury-cramps') >= 0,
      'and cramp has its own question (the record was unreachable too)');

    // THE REACH GATE. A chip that matches nothing is a dead control, and a RECORD
    // that no chip can match is invisible: reachable by typing its title or
    // nothing else. Measured before the bike/camp chips, a 3-day cold cycling trip
    // carried 160 records of which 71 (44%) no chip reached — the whole cycling
    // set among them, which is how 66 records shipped and 49 of them stayed
    // hidden in the one surface that is supposed to list them.
    //
    // So reach is now a CONTRACT, measured on a trip that exercises the widest
    // spread (cold + camping + cycling): at most REACH_ALLOWANCE records may be
    // unreachable, and the stragglers are named in the failure so a new tranche
    // that goes invisible says WHICH records.
    const REACH_ALLOWANCE = 10;
    const wide = cat.pickHelperAdviceForTrip({}, {
      hasTrip: true, phase: 'active', activity: 'Cycling 🚴',
      durationDays: 3, season: 'summer', cold: 2, overnight: true
    });
    const widePool = wide.tips.concat(wide.emergency);
    const reached = {};
    cat.HELPER_ISSUES.forEach((i) => widePool.forEach((rec) => {
      if (cat.helperAdviceMatchesIssue(rec, i.id)) reached[rec.id] = true;
    }));
    const unreachable = widePool.filter((rec) => !reached[rec.id]);
    t.assert(unreachable.length <= REACH_ALLOWANCE,
      'at most ' + REACH_ALLOWANCE + ' of a wide trip records are reachable by no chip ('
        + unreachable.length + ' of ' + widePool.length + ' — '
        + (unreachable.map((r) => r.id).join(', ') || 'none') + ')');
    // And the two chips that closed the gap have to keep reaching something.
    t.assert(widePool.some((rec) => cat.helperAdviceMatchesIssue(rec, 'bike')),
      'the bike chip reaches the cycling records it was added for');
    t.assert(widePool.some((rec) => cat.helperAdviceMatchesIssue(rec, 'camp')),
      'the camp chip reaches the overnight records it was added for');

    // NOTHING IS BROWSE-ONLY (user request 2026-10-17). The tree's contract used
    // to be "every leaf is answerable", which said nothing about the records no
    // leaf NAMED: 168 of 251 records could not be reached by answering questions
    // at all — the entire maintenance/prevention half of the catalogue (gears,
    // chains, stakes, shoe fit, layering), the person-side tick illness, and the
    // remote/stranded emergency variants. The filter rows and the search field
    // could reach them, and the triage path could not, which is a difference a
    // reader in a hurry feels immediately.
    //
    // Reachability is now the contract: every record the catalogue ships is the
    // answer to at least one question a reader can answer.
    const namedByTree = {};
    tree.forEach((loc) => (loc.symptoms || []).forEach((sym) => {
      cat.triageLeafIds(loc.id, sym.id).forEach((id) => { namedByTree[id] = true; });
      (sym.severity || []).forEach((sev) => {
        cat.triageLeafIds(loc.id, sym.id, sev).forEach((id) => { namedByTree[id] = true; });
      });
    }));
    // ONE deliberate exception: `first-aid-kit-plan` is the PLACEHOLDER for the
    // kit MODAL (the panel drops it the moment the bridge composes the real
    // plan), so it is not advice a leaf should point at.
    const orphans = items.filter((r) => r.id !== 'first-aid-kit-plan' && !namedByTree[r.id]);
    t.assert(orphans.length === 0,
      'every catalogue record is the answer to at least one triage question (orphans: '
        + (orphans.map((r) => r.id).join(', ') || 'none') + ')');

    // The three groups the reported limitation named, pinned individually so a
    // future trim cannot quietly re-orphan them.
    t.assert(cat.triageLeafIds('bike', 'drivetrain').indexOf('activity-bike-shifting-issues') >= 0,
      'the bike branch answers a gearing/chain question \u2014 the maintenance records were browse-only');
    t.assert(cat.triageLeafIds('bike', 'stranded').indexOf('activity-bike-stranded') >= 0,
      'a bike broken far from anywhere has its own answer');
    t.assert(cat.triageLeafIds('head', 'fever').indexOf('activity-hike-tick-illness') >= 0,
      'a fever after a tick reaches the tick-borne illness record (a PERSON, not the dog)');
    t.assert(cat.triageLeafIds('limbs', 'cantWalk').indexOf('activity-walk-stranded') >= 0,
      'cannot-walk answers the remote walking variants');
    t.assert(cat.triageLeafIds('feet', 'fit').indexOf('activity-run-shoe-width') >= 0,
      'shoe fit is a question, not only a filter');
    t.assert(cat.triageLeafIds('gear', 'tools').indexOf('advice-gear-repair-kit') >= 0,
      'and the repair kit is reachable by asking about the tools');

    // THE COVERAGE RULE (the defect a user reported): an answer must never be
    // permission-dependent. A reader whose tent is leaking on a dry night was
    // told "no advice in the catalogue covers this" because the leak records are
    // gated on `rain` and the forecast had not mentioned rain — 14 of 35 leaves
    // were empty for a plain dry active trip.
    //
    // So the tree is checked against the CATALOGUE, not the trip: every leaf of
    // every location (at every declared severity) must name at least one record
    // the catalogue actually holds. If this ever fails, some question in the
    // assistant leads to an empty screen.
    const leaves = [];
    tree.forEach((loc) => (loc.symptoms || []).forEach((sym) => {
      const sevs = (sym.severity && sym.severity.length) ? sym.severity : [''];
      sevs.forEach((sev) => leaves.push({ loc: loc.id, sym: sym.id, sev: sev, label: loc.id + '/' + sym.id + (sev ? '@' + sev : '') }));
    }));
    const uncoverable = [];
    leaves.forEach((leaf) => {
      const got = cat.triageCatalogRecords({ location: leaf.loc, symptom: leaf.sym, severity: leaf.sev });
      const ids = cat.triageLeafIds(leaf.loc, leaf.sym, leaf.sev);
      if (!got.length || got.length !== ids.length) uncoverable.push(leaf.label + ' (' + ids.length + ' ids → ' + got.length + ' found)');
    });
    t.assert(leaves.length >= 35, 'the tree carries every leaf it claims (' + leaves.length + ')');
    t.assert(uncoverable.length === 0,
      'EVERY leaf names a record the catalogue holds, so no question can dead-end (uncoverable: ' + (uncoverable.join(', ') || 'none') + ')');
    // And the shape of the resolver itself: it returns the leaf in order.
    const leak = cat.triageCatalogRecords({ location: 'camp', symptom: 'leak' });
    t.assert(leak.length > 0 && leak[0].id === 'advice-rain-tent-leakage',
      'triageCatalogRecords resolves a leaf in leaf order (camp/leak leads with the leak record)');
    t.assert(cat.triageCatalogRecords({ location: 'camp', symptom: 'leak' })[0].steps.length > 0,
      'and the record it resolves is the real one, with its steps');
    // The panel's answer prefers the TRIP's record, then the catalogue's.
    t.assert(cat.triageMatch(pool, { location: 'camp', symptom: 'leak' }).length === 0
      && cat.triageCatalogRecords({ location: 'camp', symptom: 'leak' }).length > 0,
      'a dry trip carries no leak record and still has one available from the catalogue — the case the fix exists for');
  }

  // ── 8. The activity pill vocabulary ──────────────────────────────────────
  // The filter bar's activity row asks "which activity am I doing?" in the APP's
  // ids (hiking / walk / running / cycling, from GearKit.ACT_ID_LABELS) while
  // the records declare STEMS (`applies.activity: ['hike']`, `['bike']`).
  // HELPER_ACTIVITIES is the translation, and it is the piece that was wrong
  // when the row was first written: pills keyed on `hiking`/`cycling` against
  // `hike`/`bike` records mean three of four pills could never match anything and
  // the fourth hid every other activity. These assertions make the mapping a
  // contract rather than a comment:
  console.log('\nactivity pills: the app\'s ids map onto the records\' stems, both ways');
  {
    const cat = adviceCtx({ draft: DRAFT, phase: 'pre-deploy' }).api;
    const items = cat.HELPER_ITEMS;
    const acts = cat.HELPER_ACTIVITIES;

    t.assert(Array.isArray(acts) && acts.length === 4,
      'the vocabulary publishes the four canonical activities (got ' + (acts ? acts.length : 0) + ')');
    const APP_IDS = ['hiking', 'walk', 'running', 'cycling'];
    t.assert(acts.map((a) => a.id).join(',') === APP_IDS.join(','),
      'and they are GearKit.ACT_ID_LABELS\' own ids, in its order (got '
        + acts.map((a) => a.id).join(',') + ')');
    t.assert(acts.every((a) => a.emoji && a.emoji.indexOf('\uFFFD') < 0),
      'every pill carries a glyph the renderer can print');
    t.assert(acts.every((a) => Array.isArray(a.keys) && a.keys.length),
      'every pill declares the record stems it answers for');

    // The partition: every stem a record actually declares is claimed by exactly
    // ONE pill. Zero is a pill that cannot reach the record; two is a pill that
    // reaches records it does not answer for. Either way the row lies.
    const claims = {};
    acts.forEach((a) => (a.keys || []).forEach((k) => {
      claims[k] = (claims[k] || 0) + 1;
    }));
    const doubleClaimed = Object.keys(claims).filter((k) => claims[k] > 1);
    t.assert(doubleClaimed.length === 0,
      'no stem is claimed by two pills (double: ' + (doubleClaimed.join(', ') || 'none') + ')');
    const unclaimed = [];
    const used = {};
    items.forEach((r) => {
      const list = (r.applies && r.applies.activity) || [];
      list.forEach((tok) => {
        const k = String(tok).toLowerCase();
        if (used[k]) return;
        used[k] = true;
        if (!claims[k]) unclaimed.push(k + ' (' + r.id + ')');
      });
    });
    t.assert(unclaimed.length === 0,
      'every stem a record declares is claimed by a pill (unclaimed: ' + (unclaimed.join(', ') || 'none') + ')');

    // Every pill reaches records — a pill that matches nothing is a dead control.
    const dead = acts.filter((a) => !items.some((r) => cat.helperAdviceMatchesActivity(r, a.id)));
    t.assert(dead.length === 0,
      'every activity pill matches at least one record (dead: ' + (dead.map((a) => a.id).join(', ') || 'none') + ')');
    // …and the counts are the ones the record tranches actually shipped. A pill
    // that quietly reached 1 record would be a row of dead-looking controls over
    // the whole cycling tranche, so the floor is measured, not assumed.
    const counts = {};
    acts.forEach((a) => { counts[a.id] = items.filter((r) => cat.helperAdviceMatchesActivity(r, a.id)).length; });
    t.assert(counts.cycling >= 60 && counts.hiking >= 30 && counts.running >= 15 && counts.walk >= 10,
      'each pill reaches its tranche (cycling=' + counts.cycling + ', hiking=' + counts.hiking
        + ', running=' + counts.running + ', walk=' + counts.walk + ')');

    // The stem translation itself, stated as behaviour: a cycling pill keeps the
    // bike-stem records and drops the hike-only ones, and the two never overlap
    // by accident.
    const bikeRec = items.find((r) => (r.applies.activity || []).indexOf('bike') >= 0);
    const hikeRec = items.find((r) => {
      const a = r.applies.activity || [];
      return a.indexOf('hike') >= 0 && a.indexOf('bike') < 0;
    });
    t.assert(!!bikeRec && cat.helperAdviceMatchesActivity(bikeRec, 'cycling') === true
      && cat.helperAdviceMatchesActivity(bikeRec, 'hiking') === false,
      "a record declaring ['bike'] answers the cycling pill and not the hiking one");
    t.assert(!!hikeRec && cat.helperAdviceMatchesActivity(hikeRec, 'hiking') === true
      && cat.helperAdviceMatchesActivity(hikeRec, 'cycling') === false,
      "and a record declaring ['hike'] the other way round");
    const both = items.find((r) => {
      const a = r.applies.activity || [];
      return a.indexOf('hike') >= 0 && a.indexOf('bike') >= 0;
    });
    t.assert(!both || (cat.helperAdviceMatchesActivity(both, 'hiking')
      && cat.helperAdviceMatchesActivity(both, 'cycling')),
      'a record declaring BOTH stems answers both pills (' + (both ? both.id : 'none to check') + ')');

    // Fail-closed edges, because the row's state survives re-renders.
    t.assert(items.every((r) => cat.helperAdviceMatchesActivity(r, 'all')),
      "'all' keeps every record (the row's no-selection state)");
    t.assert(items.every((r) => cat.helperAdviceMatchesActivity(r, '')),
      'and so does an empty selection');
    t.assert(items.every((r) => cat.helperAdviceMatchesActivity(r, 'skiing') === false),
      "an id the vocabulary does not publish keeps NOTHING (it is not 'the whole list')");
    t.assert(cat.helperAdviceMatchesActivity({ applies: {} }, 'hiking') === false,
      'a record that declares no activity is not "hiking advice"');
    t.assert(cat.helperAdviceMatchesActivity(null, 'hiking') === false, 'a missing record matches nothing');
    t.assert(cat.helperActivityKeys('cycling').indexOf('bike') >= 0
      && cat.helperActivityKeys('skiing') === null,
      'helperActivityKeys publishes the stems for a known id and null for an unknown one');

    // The predicate and the shared filter predicate agree — the panel has ONE
    // rule for "does this card survive", and the exported one is that rule.
    const sample = items.filter((r) => cat.helperAdviceMatchesActivity(r, 'cycling')).slice(0, 20);
    t.assert(sample.every((r) => cat.helperAdvicePasses(r, { activity: 'cycling' }))
      && sample.every((r) => cat.helperAdvicePasses(r, {})),
      'helperAdvicePasses reads the activity pill like the rest of the filters');
  }

  const ok = t.report();
  process.exit(ok ? 0 : 1);
})();
