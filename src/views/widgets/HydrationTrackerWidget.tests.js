/**
 * HydrationTrackerWidget.tests.js — dashboard hydration & nutrition tracker tests.
 *
 * Coverage (8 groups):
 *   1. Source check (no imports, window attach, compact visual contract).
 *   2. Mount renders the concise visual summary.
 *   3. Compact view keeps detailed inspector metrics out of its markup.
 *   4. Mount populates headline targets from draft intensity.
 *   5. Nutrition intensity scaling (low < mod < high).
 *   6. Reduced-motion CSS fallback is present.
 *   7. Unmount clears slot.
 *
 * Run:    node src/views/widgets/HydrationTrackerWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach(f => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'HydrationTrackerWidget.mjs'), 'utf8');
// Shared HydrationScenario service — the Active-Trip test group injects it
// into the sandbox and wires the real window.HydrationScenarioCalculator
// bridge (the same bridge the full planner exposes in production), so the
// compact card must derive the SAME trip total as the planner + Gear Pack.
const hydrationScenarioSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'HydrationScenario.mjs'), 'utf8');
// The widget grades the trip through the ONE shared resolver
// (js/services/EffortGrade.mjs). The page gets it from the module import the
// stripEsm loader removes, so the sandbox gets the REAL service first — not a
// test double — exactly as it does with the scenario service above.
const effortGradeSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'EffortGrade.mjs'), 'utf8');
// The Gear Pack sync line reads the pack's own seams: the checklist + the
// AUTO/MANUAL mode key are owned by GearPackCore (the ONE verdict,
// gearPackPlanSyncState). Production gets those through the module imports the
// stripEsm loader removes, so the sandbox injects the REAL core source first —
// same MapWidget pattern as the two services above.
const gearPackCoreSrc = fs.readFileSync(path.join(WIDGET_DIR, 'GearPackCore.mjs'), 'utf8');
// How far the meal plan has got — the ONE summary the card and its full widget
// share. Injected like the other services: the page gets it from the module
// import stripEsm removes, so the sandbox gets the REAL source.
const mealPlanBriefSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', 'services', 'MealPlanBrief.mjs'), 'utf8');
// The meal planner's doorway (line markup + opener + wiring), shared with the
// full widget. No imports of its own, so it is inlined as-is.
const mealPlanDoorwaySrc = fs.readFileSync(path.join(WIDGET_DIR, 'MealPlanDoorway.mjs'), 'utf8');

function loadWidget(sandbox) {
  vm.runInContext(stripEsm(effortGradeSrc), sandbox, { filename: 'EffortGrade.mjs' });
  vm.runInContext(stripEsm(gearPackCoreSrc), sandbox, { filename: 'GearPackCore.mjs' });
  // Row NAMES are the checklist keys, so the widget derives them through the
  // shared scenario service — the same derivation the pack renders.
  vm.runInContext(stripEsm(hydrationScenarioSrc), sandbox, { filename: 'HydrationScenario.mjs' });
  // The meal-progress summary, which reads the scenario + the planner + the
  // store. Its own import of the scenario service is what stripEsm removes, so
  // the sandbox already holds those functions by the time it is evaluated.
  vm.runInContext(stripEsm(mealPlanBriefSrc), sandbox, { filename: 'MealPlanBrief.mjs' });
  vm.runInContext(stripEsm(mealPlanDoorwaySrc), sandbox, { filename: 'MealPlanDoorway.mjs' });
  vm.runInContext(stripEsm(mjsSrc), sandbox);
}

// Shared NUTRITION_CONFIG fixture (same shape the Gear Pack tests use): the
// scenario math reads it off window, so every AT group needs the same stub.
const NUTRITION_CONFIG_STUB = {
  intensity: { rates: {
    low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
    standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
    aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 }
  } },
  environment: { tiers: [
    { tempC: 35, envMult: 1.5, exclusive: false },
    { tempC: 28, envMult: 1.3, exclusive: false },
    { tempC: 25, envMult: 1.1, exclusive: true }
  ] },
  electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
  human: { restWater: 0.6, restCal: 1 },
  dog: { restWater: 0.9, restCal: 1.6 },
  consumables: { kcalPerKg: 4000 }
};

// THE FIGURE THE ORB STATES: what the bag packs on its heaviest leg when the
// engine states one (over a carry cap the plan gathers the rest), else the
// plan's own total — the same read `_scenarioData` makes.
function cardWaterL(scen) {
  const packed = Number(scen && scen.resupply && scen.resupply.waterPackedL);
  return (isFinite(packed) && packed > 0) ? packed : Number(scen && scen.totalWater);
}
// …printed the way the orb prints it (`_fmtNum`: a whole litre is "3", not
// "3.0"), so an expectation can be compared against the markup directly.
function num1(v) { return String(Math.round(Number(v) * 10) / 10); }

// Active-Trip sandbox with the FULL scenario bridge (the shape production
// exposes: window.HydrationScenarioCalculator from HydrationTrackerFull) plus
// the persisted draft the pack's own recipe reads. `extraStorage` seeds the
// checklist and the pack-sync mode key.
function buildAtSandbox(extraStorage) {
  const storage = Object.assign({
    'td_shell_mode': 'deployed',
    'td_shell_designer_draft': JSON.stringify({ activity: 'hike', durationDays: 1 })
  }, extraStorage || {});
  const sb = buildSandbox({ storage: storage });
  sb.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
  loadWidget(sb.sandbox);
  // The bridge is wired AFTER the sources are evaluated: it hands over the
  // sandbox's own functions, so assigning it first would copy `undefined`
  // (the service hasn't run yet) and the widget would see a bridge whose
  // methods are missing.
  sb.sandbox.window.HydrationScenarioCalculator = {
    tripDraftScenario: sb.sandbox.tripDraftScenario,
    readTripDraftScenario: sb.sandbox.readTripDraftScenario,
    calculate: sb.sandbox.calculateScenario
  };
  sb.storage = storage;
  // The pack's plan rows, derived exactly as the pack derives them — the row
  // NAMES are the checklist keys, so the assertions below key the same map the
  // production pack would.
  sb.planRows = sb.sandbox.deriveHydrationRows(sb.sandbox.calculateScenario(sb.sandbox.readTripDraftScenario()),
    function (k, f) { return f; });
  return sb;
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    // Listeners the widget binds, keyed `<fingerprint>:<type>` — the real DOM
    // dispatches them; this harness has to let a test do the same.
    _handlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([\w-]+)$/.exec(selector);
      if (idMatch) {
        const id = idMatch[1];
        if (this._innerHTML.indexOf('id="' + id + '"') === -1) return null;
        return this._mkNode('#' + id);
      }
      // Bare attribute selectors (e.g. [data-ht-resupply-route]): the real DOM
      // finds the control by its own hook, so a test must be able to as well —
      // otherwise a control the widget looks up this way is invisible to every
      // assertion and its listener can never be fired.
      const attrOnly = /^\[([\w-]+)\]$/.exec(selector);
      if (attrOnly) {
        // Presence, not `name=`: the app's hooks are often bare attributes
        // (`data-ht-resupply-route`, `data-gpa-pack-all`), which the real DOM
        // matches just the same.
        if (this._innerHTML.indexOf(attrOnly[1]) === -1) return null;
        return this._mkNode('[' + attrOnly[1] + ']');
      }
      return null;
    },
    // Fire a listener the widget bound to a node this harness handed it.
    fire(fingerprint, type, ev) {
      const fn = this._handlers[fingerprint + ':' + type];
      if (typeof fn === 'function') fn(ev || {});
      return typeof fn === 'function';
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener(type, fn) { self._handlers[fp + ':' + type] = fn; },
        removeEventListener(type) { delete self._handlers[fp + ':' + type]; },
        classList: { add() {}, remove() {}, contains() { return false; } },
        getAttribute() { return null; },
        setAttribute() {},
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: locale + '-XX' },
    // Window listeners are recorded, exactly like the document stub below: the
    // card follows the trip STARTING, which is announced as a window event.
    addEventListener(type, fn) { (winListeners[type] || (winListeners[type] = [])).push(fn); },
    removeEventListener(type, fn) {
      const list = winListeners[type] || [];
      const at = list.indexOf(fn);
      if (at !== -1) list.splice(at, 1);
    },
    console: console,
    BaseWidget: {
      header: function (emoji, title, meta, opts) {
        // Production BaseWidget.header renders opts.metaHtml raw (no w-meta
        // wrapper) — mirror that so badge placement is observable in tests.
        var metaHtml = (opts && opts.metaHtml) || '';
        return '<div class="w-h"><span class="w-emoji">' + emoji + '</span><span class="w-title">' + title + '</span>' + metaHtml + '</div>';
      },
      container: function (body, extraClass) {
        return '<div class="widget ' + (extraClass || '') + '">' + body + '</div>';
      },
    },
  };

  // Document stub capturing addEventListener registrations so tests can fire
  // the widget's once-per-load live-sync listener (td:hydration-changed)
  // and observe a re-mount — same seam as the Gear Pack's emitDoc helper.
  const winListeners = {};
  const docListeners = {};
  const docStub = {
    addEventListener(type, fn) { docListeners[type] = fn; },
    removeEventListener(type, fn) { if (docListeners[type] === fn) delete docListeners[type]; },
    dispatchEvent() {},
  };

  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: docStub,
    window: win,
    Date: Date,
    // NOTE: deliberately NO sandbox `_esc` — the widget must define its
    // own module-scope escape helper (like every sibling widget). If it
    // ever calls `_esc` without defining it, mount throws ReferenceError
    // and the test fails, catching the bug the old fake-global masked.
  };
  vm.createContext(sb);
  return {
    sandbox: sb,
    // Fire a document-level event captured by the doc stub (the widget's
    // live-sync bridge binds its listener on document).
    emitDoc: function (type, detail) {
      if (docListeners[type]) docListeners[type]({ detail: detail || {} });
    },
    // …and the WINDOW half of the same bridge (the trip start).
    emitWin: function (type, detail) {
      const list = (winListeners[type] || []).slice();
      for (let i = 0; i < list.length; i++) list[i]({ detail: detail || {} });
    },
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('HydrationTrackerWidget.mjs: static source check', (t) => {
    // The widget is loaded by the shell as a real module and reads every fact
    // from a SHARED seam — the ONE effort grade, the pack's plan rows (the
    // scenario service the pack derives them from) and the pack-sync verdict +
    // plugin gate (GearPackCore, which owns the checklist and the mode key).
    // Any other import means a surface grew its own copy again.
    const imports = (mjsSrc.match(/^\s*import\s+[^;]+;/gm) || []).map(function (s) {
      return s.replace(/\s+/g, ' ').trim();
    });
    t.assert(imports.length === 8
      && imports.some(function (i) { return /from '\/js\/services\/EffortGrade\.mjs';$/.test(i); })
      && imports.some(function (i) { return /from '\/js\/services\/HydrationScenario\.mjs';$/.test(i) && /deriveHydrationRows/.test(i); })
      && imports.some(function (i) { return /from '\/js\/services\/MealPlanBrief\.mjs';$/.test(i) && /mealPlanBrief/.test(i); })
      && imports.some(function (i) { return /from '\/js\/widgets\/MealPlanDoorway\.mjs';$/.test(i) && /mealPlanLineHtml/.test(i) && /wireMealPlanLine/.test(i); })
      && imports.some(function (i) { return /from '\/js\/widgets\/GearPackCore\.mjs';$/.test(i) && /gearPackPlanSyncState/.test(i) && /gearPackPlanRowNames/.test(i) && /_isPluginEnabled/.test(i); })
      // The On-trail dialog is the card's own logging surface: a module in the
      // same shared tree, not a private copy of the planner's list.
      && imports.some(function (i) { return /from '\/js\/widgets\/HydrationOnTrailDialog\.mjs';$/.test(i) && /openOnTrailDialog/.test(i); })
      // The resupply plan dialog is the SAME dialog the water card's resupply
      // tile opens (user request 2026-12-06) — one module, two doors.
      && imports.some(function (i) { return /from '\/js\/widgets\/ResupplyDialog\.mjs';$/.test(i) && /openResupplyDialog/.test(i); })
      && imports.some(function (i) { return /from '\/js\/stores\/hnpConsumptionStore\.mjs';$/.test(i) && /getConsumptionCount/.test(i); }),
      'imports are the sanctioned shared seams only (' + imports.join(' | ') + ')');
    // The verdict has exactly ONE owner: this card reads it, never re-derives
    // it (no private mode read + presence math beside the pack's).
    t.assert(!/_readHydrationPackMode/.test(mjsSrc) && !/td_gear_checklist/.test(mjsSrc),
      'the pack-sync card does not read the pack keys itself — GearPackCore owns them');
    t.assert(!/var intensity = draft\.intensity/.test(mjsSrc),
      'no reader falls back to the draft\u2019s raw intensity mirror');
    t.assert((mjsSrc.match(/effortGrade\(draft\)/g) || []).length === 2,
      'both the hydration and the nutrition heuristic grade through the shared resolver');
    t.assert(/window\.mountHydrationTrackerWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountHydrationTrackerWidget\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/Hydration & Nutrition/.test(mjsSrc), 'title remains Hydration & Nutrition');
    t.assert(/function getNutritionData/.test(mjsSrc), 'getNutritionData heuristic present');
    // The heuristic is the FALLBACK for a page without the engine, not a second
    // model: the dashboard derives its numbers from the shared scenario too.
    t.assert(/scenScope = 'draft'/.test(mjsSrc),
      'the dashboard derives its per-day numbers from the shared scenario engine');
    t.assert(/ht-meals/.test(mjsSrc) && /mealPlanLineHtml\(brief/.test(mjsSrc),
      'the card states the meal plan progress (not just the requirement)');
    t.assert(/ht-water-orb/.test(mjsSrc), 'compact view has a visual water orb');
    // User request: the orb is interactive on hover — it scales, the water
    // rises + waves faster, the content pops, and a tooltip shows the amount.
    t.assert(/\.ht-water-orb:hover\{[^}]*transform:scale\(1\.06\)/.test(mjsSrc),
      'orb scales up on hover');
    t.assert(mjsSrc.indexOf('.ht-water-orb:hover .ht-water-fill{height:calc(var(--ht-water-pct) + 10%)') !== -1,
      'water rises visibly on hover');
    // The tooltip now reads through the ONE unit formatter (volText), so the
    // amount follows the user's preference instead of hardcoding a bare "L".
    t.assert(/title=\"\' \+ _esc\(hData\.volText \+ ' '/.test(mjsSrc),
      'orb carries a tooltip with the water amount');
    t.assert(!/hData\.water \+ 'L'/.test(mjsSrc),
      'the tooltip no longer hardcodes a bare "L" beside the litre figure');
    // The orb's split markup (big number + small unit) keeps its shape while
    // BOTH halves come from the formatter.
    t.assert(/class="ht-amt" id="ht-amt" data-bind="ht-amt">' \+ _esc\(hData\.vol\.amount\)/.test(mjsSrc)
      && /<span class="ht-unit">' \+ _esc\(hData\.vol\.unit\)/.test(mjsSrc),
      'the orb renders amount and unit through _volumeParts (L or fl oz)');
    t.assert(/Units\.formatVolume/.test(mjsSrc),
      'the widget routes volumes through Units.formatVolume');
    t.assert(/inLitres: true/.test(mjsSrc),
      'and passes inLitres — stored litres stay metric (the TF.23 display-only contract)');
    t.assert(mjsSrc.indexOf('ht-fuel-fill') === -1,
      'no decorative fuel bar: the kcal figure is stated, not gauged (matches the planner)');
    t.assert(/function _esc/.test(mjsSrc), 'defines its own module-scope _esc escape helper');
    const escDefIdx = mjsSrc.indexOf('function _esc');
    // The first surviving call site (the orb's tooltip): the caption that used
    // to hold the earliest one is gone.
    const escUseIdx = mjsSrc.indexOf('_esc(hData.volText');
    t.assert(escDefIdx !== -1 && escUseIdx !== -1 && escDefIdx < escUseIdx, '_esc is defined before its first call site');
    // User report: the demo badge rendered inside a BLUE capsule. The badge
    // was passed as BaseWidget.header's positional `meta` arg, which wraps it
    // in <span class="w-meta"> — and the global .w-meta rule paints that
    // wrapper cyan. Regression: it must go through opts.metaHtml so the gold
    // .plugin-demo-badge renders raw, unwrapped.
    t.assert(/BaseWidget\.header\(_ico\('svgDroplet'\), 'Hydration & Nutrition', null, \{/.test(mjsSrc),
      'header passes null positional meta (no w-meta wrapper)');
    t.assert(/metaHtml: metaHtml/.test(mjsSrc),
      'demo badge is delivered via opts.metaHtml (renders raw, no blue pill)');
    t.assert(!/header\('💧'/.test(mjsSrc),
      'the title mark is a stroke droplet, not an emoji glyph');
    // AT mini-blank regression: the AT step layout stamps the slot with
    // data-widget-state="mini" BEFORE the widget mounts; setWidgetState then
    // short-circuits on the re-run (state unchanged) so the inner .widget
    // wrapper never receives the mirrored attribute. The mini SHOW rule must
    // therefore be slot-scoped ([data-widget-state="mini"], ancestor match),
    // exactly like TripRoute / NearbyTrails / Alpine — a wrapper-scoped
    // .widget[data-widget-state="mini"] rule hides both the body AND the
    // preview, leaving a blank collapsed card.
    t.assert(/\[data-widget-state="mini"\] \.ht-mini-preview\{display:flex!important/.test(mjsSrc),
      'mini preview show rule is slot-scoped ([data-widget-state="mini"]) — AT mini stays visible');
    t.assert(!/\.widget\[data-widget-state="mini"\] \.ht-mini-preview/.test(mjsSrc),
      'no wrapper-scoped mini preview rule remains (AT blank-mini regression)');
    t.assert(/\[data-widget-state="mini"\] \.ht-body\{display:none!important\}/.test(mjsSrc),
      'mini body hide rule is slot-scoped');
  });

  await tester.group('the water card logs a drink in ONE press', (t) => {
    // User request 2026-12-03: "allow me to consume the water directly …
    // a small CTA that tapping there shows a quick menu with the
    // recommended consumption but also some other alternatives, the user
    // taps and it logs directly". The small door, its menu and the press
    // that IS the log.
    t.assert(/data-ht-quick="water"/.test(mjsSrc), 'the water card carries the small door');
    t.assert(/data-ht-quick-menu="water" hidden/.test(mjsSrc),
      'and its menu starts closed');
    t.assert(/data-ht-quick-ml="' \+ ml/.test(mjsSrc), 'each alternative is one press');
    t.assert(/data-ht-quick-more="water"/.test(mjsSrc),
      'and an other-amount press is the way to the full list');
    t.assert(/onTrailQuickAmounts\(rec\)/.test(mjsSrc),
      'the offered amounts are the dialog\u2019s own rule, not a second list');
    t.assert(/logOnTrailUse\(pickMl\)/.test(mjsSrc),
      'a press logs through the one water ledger the dialog writes');
    t.assert(/\.ht-quick-btn\{[^}]*min-height:44px/.test(mjsSrc),
      'the door keeps a 44px target');
    t.assert(/\.ht-quick-item\{[^}]*min-height:44px/.test(mjsSrc),
      'and so does every amount in its menu');
    t.assert(/\.ht-quick-btn:focus-visible/.test(mjsSrc),
      'keyboard focus is visible on the door');
    t.assert(/\.ht-quick-menu\[hidden\]\{display:none\}/.test(mjsSrc),
      'a closed menu is not painted');
    t.assert(/aria-expanded/.test(mjsSrc) && /aria-haspopup="menu"/.test(mjsSrc),
      'the door states its menu and whether it is open');
    // Two doors, one per kind: the water card's amounts and the food card's
    // meal actions — each built by its own builder, never a second copy.
    t.assert((mjsSrc.match(/data-ht-quick=/g) || []).length === 2,
      'each card owns exactly one caret door');
    // A mis-tapped drink is reversible from the same menu (audit 2026-12-03):
    // the row exists only while a drink is in the ledger, and its press is the
    // dialog's own undo — one store, one rule.
    t.assert(/Number\(s\.usedL\) > 0/.test(mjsSrc) && /data-ht-quick-undo="1"/.test(mjsSrc),
      'a logged drink can be taken back from the same menu');
    t.assert(/undoOnTrailUse\(\)/.test(mjsSrc),
      'through the dialog\u2019s own undo, one ledger');
  });

  await tester.group('the row is the log, and an amount previews its own drop', (t) => {
    // User request 2026-12-04: "the LOG button shows a dialog … we basically
    // duplicate the information multiple times. and the user doesn't know what
    // those CTAs do." One decision per card now: the row logs what it asks for,
    // and the caret beside it holds the sizes and the way to the full sheet.
    t.assert(/data-ht-next-ml="' \+ recMl/.test(mjsSrc),
      'the water row carries the amount its press logs');
    t.assert(/data-ht-next-meal="' \+ _esc\(mealName\)/.test(mjsSrc),
      'the food row carries the meal its press logs');
    t.assert(/logOnTrailUse\(rowMl\)/.test(mjsSrc),
      'a water row press records through the same ledger as the menu');
    t.assert(/toggleOnTrailItem\(rowMeal\)/.test(mjsSrc),
      'a food row press records the meal through the dialog\u2019s own store');
    t.assert(/openOnTrailDialog\(\{ group: group \}\)/.test(mjsSrc),
      'the sheet stays the fallback when nothing can be logged');
    // The asked amount is stated ONCE — in the title. It is no longer repeated
    // by the button, and the meter no longer prints a second "next" figure.
    t.assert(mjsSrc.indexOf("meterAsk', '{n} next'") === -1,
      'no second statement of the amount beside the bar');
    t.assert(mjsSrc.indexOf("meterWaterLeft', '{left} of {total} in pack'") !== -1,
      'the supply label states no unit of its own (the volumes carry theirs)');
    // Hover/focus preview: the bar shrinks to what would be left.
    t.assert(/data-ht-meter data-ht-left=/.test(mjsSrc),
      'the meter states its numbers for the preview');
    t.assert(/function _previewQuickAmount/.test(mjsSrc)
      && /classList\.add\('is-preview'\)/.test(mjsSrc),
      'an amount previews the drop before it is pressed');
    t.assert(/pointerover/.test(mjsSrc) && /focusin/.test(mjsSrc),
      'and the preview follows the pointer AND the keyboard');
    t.assert(/\.ht-meter\.is-preview \.ht-meter-fill\{width:var\(--ht-preview-w/.test(mjsSrc),
      'the preview is the same bar, not a second gauge');
    t.assert(mjsSrc.indexOf("meterAfter', '{n} after'") !== -1,
      'the caption names what would be left');
    // No bar and no separate steps button on the food card.
    t.assert(mjsSrc.indexOf('ht-next-steps') === -1, 'no steps button on the card face');
    t.assert(/data-ht-steps="' \+ _esc\(stepsMeal\)/.test(mjsSrc),
      'the recipe lives in the card\u2019s caret menu');
    t.assert(/data-ht-quick-menu="food"/.test(mjsSrc), 'with the meal list beside it');
  });

  await tester.group('_esc escapes HTML at the output boundary', (t) => {
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const esc = sb.sandbox._esc;
    t.assert(typeof esc === 'function', '_esc is available in module scope');
    t.assert(esc('<b>"x" & y</b>') === '&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;', '_esc escapes <, >, &, and "');
    t.assert(esc(null) === '', '_esc null-safe');
    t.assert(esc(undefined) === '', '_esc undefined-safe');
  });

  await tester.group('mount renders the concise visual summary', (t) => {
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    t.assert(slot._innerHTML.indexOf('hydration-tracker-widget') !== -1, 'renders tracker widget');
    t.assert(slot._innerHTML.indexOf('Hydration & Nutrition') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('ht-visual') !== -1, 'renders visual summary');
    t.assert(/class="w-emoji"[^>]*><svg/.test(slot._innerHTML),
      'the title mark is a stroke SVG');
    t.assert(!/[💧🍎🍱🧂🚶🎒📊📋⚠]/.test(slot._innerHTML),
      'the card uses stroke icons, not emoji glyphs');
    t.assert(slot._innerHTML.indexOf('% of a 4,000 kcal day') === -1,
      'no percentage-of-a-4,000-kcal-day scale (the bar it described is gone)');
    // RE-LAID OUT 2026-11-20: the word that places the figure moved OUT of the
    // orb and under its tile, where it can be read at the same size as the fuel
    // tile's own label — the two numbers are peers now, so their captions are.
    t.assert(/class="ht-stat-lbl">(Water|Agua)? ?per day/.test(slot._innerHTML)
      || /class="ht-stat-lbl">Water per day/.test(slot._innerHTML),
      'the water tile states whether it is a daily plan or a trip carry');
    t.assert(slot._innerHTML.indexOf('ht-stat-lbl') !== -1 && slot._innerHTML.indexOf('ht-actions') !== -1,
      'the tiles and the side-by-side CTAs are the new body');
    t.assert(slot._innerHTML.indexOf('ht-water-fill') !== -1, 'renders animated water fill');
    t.assert(slot._innerHTML.indexOf('ht-fuel-fill') === -1, 'renders no fuel fill');
    t.assert(slot._innerHTML.indexOf('role="img"') !== -1, 'visual summary has an accessible name');
    // Collapse contract: the mini preview must be a DIRECT child of the
    // .widget wrapper (registry hides every other direct child in mini
    // mode) — wrapping it in .ht-root made the collapsed card blank.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="ht-root"'),
      'collapsed preview is a direct child of .widget (blank-mini regression)');
  });

  await tester.group('a card mounted before the start follows the trip when it begins', (t) => {
    // User report 2026-12-03: "the trip started, but this doesn't seem to be
    // notified". The card heard the plan's steps and the consumption log, but
    // not the START itself — so a card mounted while the trip was still
    // pre-deploy kept stating targets after it had begun. The start writes the
    // confirm state and announces it (`atSaveConfirmState`), and the card now
    // re-mounts on that event.
    const storage = { td_shell_mode: 'deployed' };
    const sb = buildSandbox({ storage: storage });
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {
      draft: {
        origin: 'Sierra', activity: 'hike', durationDays: 1,
        waterTargetL: 2.5, kcalTarget: 2000,
      },
    });
    t.assert(slot._innerHTML.indexOf('hydration-tracker-widget') !== -1,
      'the card is mounted while the trip has not started');
    // A repaint is the observable change: the pre-start paint is replaced.
    slot.innerHTML = '<div class="stale-paint">stale</div>';
    // The trip starts: the confirm state lands and the change is announced.
    storage['td_active_trip_confirm_state'] = JSON.stringify({ tripState: 'active', startedAt: 1 });
    sb.emitWin('at:confirm-state-changed');
    t.assert(slot._innerHTML.indexOf('stale-paint') === -1,
      'the start repaints the card (got ' + slot._innerHTML.slice(0, 120) + ')');
    t.assert(slot._innerHTML.indexOf('hydration-tracker-widget') !== -1,
      'and the card is drawn again from the state every surface reads');
  });

  await tester.group('collapsed mini preview shows the pace (L/h) plus water and calories', (t) => {
    // Daily-heuristic mode: the label is just the intensity, so the mini must
    // surface the per-hour pace explicitly (user request: most important info
    // in the collapsed card).
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { intensity: 'high', activity: 'Hiking', crew: 'Solo' } });
    const html = slot._innerHTML;
    const mini = html.slice(html.indexOf('widget-mini-preview'), html.indexOf('class="ht-root"'));
    // high + Hiking + Solo → (5.5 + 0.5) × 0.85 = 5.1 L; rate = 5.1/12 = 0.42 L/h.
    // The headline is the FIGURE (the same formatted pair the orb states), and
    // the line beside it leads with the pace. It used to be a bare percentage
    // fed by the orb's decorative fill, which measured nothing.
    t.assert(/class="ht-mini-fig"><span class="ht-mini-fig-num">5\.1<\/span><span class="ht-mini-fig-unit">L<\/span>/.test(mini),
      'mini headline states the water total as the big figure (5.1 L)');
    t.assert(/class="ht-mini-label">0\.42 L\/h/.test(mini),
      'and the pace leads the line beside it (0.42 L/h)'
        + ' — got "' + ((mini.match(/class="ht-mini-label">([^<]*)/) || [])[1] || 'none') + '"');
    t.assert(mini.indexOf('ht-mini-fig">20%') === -1 && !/%<\/span>/.test(mini),
      'the collapsed card no longer leads with a bare percentage');
    t.assert(/3,600 kcal/.test(mini), 'mini sub line shows the calorie total (3,600 kcal)');
    t.assert(/High exertion/.test(mini), 'mini sub line keeps the intensity/context label');
    t.assert(/est\. nutrition/.test(mini), 'heuristic mini still flags est. nutrition');
    // User request ("mini mode needs improvements"): the widget's promise is
    // water + electrolytes + calories — the tabs were computed but never
    // rendered. The collapsed card now carries them too.
    t.assert(/· 10 tabs/.test(mini), 'mini sub line shows the electrolyte tab count (10 tabs)');
  });

  // User request: "we need a limit of how much liters of water and kg of food
  // the user can carry at once … maybe a warning in the hydration widget and
  // full widget? maybe some integration with the trip dialer or waypoint widget
  // so the user knows that needs to get more water".
  await tester.group('carry-limit advisory: states the cap, the shortfall and where to restock', (t) => {
    // A 4-day high-intensity hike: the trip is FOUR days (the draft's own
    // length — `durationSource: 'overnight'` no longer collapses it to two),
    // and its legs carry more than the default 3 L / 1.5 kg limit, so the plan
    // flags it. The draft is the designer's own vocabulary (what Active Trip
    // maps).
    const draft = { activity: 'hike', intensity: 'high', durationDays: 4, durationSource: 'overnight' };
    const sb = buildAtSandbox({ 'td_shell_designer_draft': JSON.stringify(draft) });
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
    const html = slot._innerHTML;
    // It was written but never rendered (`_buildResupplyWarningHtml` had no
    // caller), so the card the user asked to warn about resupply showed nothing.
    t.assert(html.indexOf('ht-resupply-warn') !== -1,
      'the card renders the carry-limit advisory at all');
    t.assert(html.indexOf('carry limit 3 L \u00b7 1.5 kg') !== -1,
      'it states the LIMIT the leg exceeded, not only the shortfall');
    // Two figures, stated once each and in one unit style: the parts used to
    // read "gather 8.8L water along the way · gather 1.38kg food along the way"
    // — a repeated verb and a repeated place, with the unit jammed onto the
    // number (user request: "simplify this, remove duplications").
    t.assert(html.indexOf('8.8 L water') !== -1 && html.indexOf('1.38 kg food') !== -1,
      'and what has to be gathered across the 4-day plan\u2019s legs');
    t.assert(html.indexOf('along the way') === -1,
      'with no second copy of "along the way" per figure');
    // THE PILL ON EACH CARRY TILE (user request 2026-12-11: "mention how many
    // liters we need to resupply later during the trip … maybe a small badge or
    // something? do something similar with the food as well"). The tile says
    // what goes in the bag; the badge says how much of it runs out and has to
    // be gathered again — the plan's own shortfall, not a second estimate.
    t.assert((html.match(/class="ht-resupply-badge"/g) || []).length === 2,
      'both carry tiles carry the restock pill');
    t.assert(html.indexOf('>8.8 L to restock<') !== -1,
      'the water tile states the litres to gather mid-trip');
    t.assert(html.indexOf('>1.38 kg to restock<') !== -1,
      'and the fuel tile the kilograms');
    t.assert(/class="ht-resupply-badge" title="8\.8 L of the carry is used up/.test(html),
      'the pill explains itself in its tooltip rather than in more visible copy');
    t.assert(html.indexOf('ht-resupply-badge" role="button"') === -1,
      'and it is a stated fact, not a control that looks pressable');
    t.assert(html.indexOf('Resupply needed') !== -1, 'with the advisory lead-in');
    // NO BADGE WITHOUT A SHORTFALL (below, in 'a plan the bag covers …'): an
    // amber "0 L to restock" pill would be a warning about nothing.

    // WHERE: the derived split names no stop and says so rather than inventing a
    // place; the route card is named as the surface that owns the tagging.
    t.assert(html.indexOf('no restock stops tagged yet') !== -1,
      'an untagged plan says so instead of naming a stop that does not exist');
    // A real BUTTON (the CTA was a span that looked like a link and did nothing).
    t.assert(/<button type="button" class="ht-resupply-cta" data-ht-resupply-route/.test(html),
      'the CTA is a native button carrying the route hook');
    t.assert(html.indexOf('aria-label="Open the trip route to tag resupply stops"') !== -1,
      'and an accessible name that says where it goes');
    // Compacted to one line (user request: "this is a widget so it should be
    // simpler") — the detail still has to be reachable, so it rides the title
    // and the region's accessible name instead of three lines of copy.
    t.assert(/class="ht-resupply-warn" role="status" title="[^"]*carry limit 3 L/.test(html),
      'the shortfall + carry limit ride the advisory tooltip');
    t.assert(/class="ht-resupply-warn" role="status" title="[^"]*no restock stops tagged yet/.test(html),
      'and so does the restock state');
    // The lead is a PRESS now, not a span: it opens the resupply plan dialog
    // (user request 2026-12-06: "we need the same dialog too"). Still the short
    // sentence — the paragraph stays in the tooltip and the region's name.
    t.assert(/class="ht-resupply-lead ht-resupply-lead--press" data-ht-resupply-dialog aria-label="[^"]*">Resupply needed</.test(html),
      'the visible line is the short lead, and it is the door to the plan dialog');
    t.assert(html.indexOf('role="status"') !== -1 && html.indexOf('role="alert"') === -1,
      'a standing fact about the plan is role=status, not an alert fired on every repaint');

    // Pressing it opens the ROUTE card — the surface that owns resupply tagging —
    // through the canonical full-panel seam.
    const opened = [];
    sb.sandbox.window.globalOpenWidgetFullPanel = (name) => { opened.push(name); return true; };
    const fired = slot.fire('[data-ht-resupply-route]', 'click', { stopPropagation() {} });
    t.assert(fired, 'the advisory control has a click listener bound');
    t.assert(opened.length === 1 && opened[0] === 'TripRoute',
      'and it opens the Trip Route card (got ' + JSON.stringify(opened) + ')');
  });

  await tester.group('a plan the bag covers carries no restock pill', (t) => {
    // The pill states a SHORTFALL. A one-day hike inside the carry cap has none,
    // so the tiles stay as they were — an amber pill reading "0 L to restock"
    // would be a warning about nothing.
    const draft = { activity: 'hike', intensity: 'low', durationDays: 1, durationSource: 'day' };
    const sb = buildAtSandbox({ 'td_shell_designer_draft': JSON.stringify(draft) });
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
    const html = slot._innerHTML;
    t.assert(html.indexOf('ht-stat--water') !== -1 && html.indexOf('ht-stat--fuel') !== -1,
      'precondition: both carry tiles are on the card');
    // The stylesheet names the class too, so the assertion is on the MARKUP.
    t.assert(html.indexOf('class="ht-resupply-badge"') === -1,
      'and neither carries a pill, because nothing has to be gathered again');
  });

  await tester.group('the carried water is what the bag packs, not the trip total', (t) => {
    // User report 2026-12-11: "we only carry 3 L. not 3.8 L. 3.8 L is the total
    // planned water." Over a carry cap the plan packs the cap and gathers the
    // rest, so the card states the load the bag holds — the same figure the
    // planner's row steps and the resupply chip names.
    const draft = { activity: 'hike', intensity: 'high', durationDays: 4, durationSource: 'overnight' };
    const sb = buildAtSandbox({ 'td_shell_designer_draft': JSON.stringify(draft) });
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
    const scen = sb.sandbox.calculateScenario(sb.sandbox.readTripDraftScenario());
    t.assert(scen.resupply && scen.resupply.legsNeedingResupply.length > 0,
      'precondition: the plan overflows its carry cap');
    const packed = Number(scen.resupply.waterPackedL);
    const whole = Number(scen.totalWater);
    t.assert(packed > 0 && packed < whole,
      'precondition: the bag packs less than the trip needs (' + packed + ' of ' + whole + ' L)');
    const orb = /data-bind="ht-amt">([^<]*)</.exec(slot._innerHTML);
    t.assert(!!orb && Number(String(orb[1]).replace(',', '.')) === Math.round(packed * 10) / 10,
      'the orb states the packed load (' + packed + ' L) — got '
        + JSON.stringify(orb && orb[1]) + ')');
    t.assert(Math.round(whole * 10) / 10 !== Math.round(packed * 10) / 10,
      'and the packed figure really is a different number from the trip total');
  });

  await tester.group('a 17h overnight card states its own window, not a 3h outing', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_mode': 'deployed' } });
    sb.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
    sb.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: sb.sandbox.tripDraftScenario,
      calculate: sb.sandbox.calculateScenario
    };
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    // The designer stores an overnight window as the fractional distance to the
    // next sunrise, so a 17h trip is 17/24 ≈ 0.71 day. The card used to read
    // "Walk · 3h" and plan 0.5 L for it (user report 2026-11-18).
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {
      draft: { origin: 'Sierra', activity: 'walk', durationDays: 17 / 24, durationSource: 'overnight' }
    });
    const html = slot._innerHTML;
    t.assert(html.indexOf('Walk \u00b7 17h') !== -1,
      'the card states the trip\u2019s own 17h window (got '
        + (html.match(/Walk \u00b7 [^<]*/) || ['none'])[0] + ')');
    t.assert(html.indexOf('Walk \u00b7 3h') === -1, 'and no longer a 3h outing');
  });

  await tester.group('collapsed mini preview dedupes the pace in scenario mode', (t) => {
    // Scenario mode: the activity label embeds the pace ("· 0.20 L/h") and the
    // headline also shows it — the mini must not repeat it in the sub line.
    const sb = buildSandbox({ storage: { 'td_shell_mode': 'deployed' } });
    sb.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
    try { vm.runInContext(stripEsm(hydrationScenarioSrc), sb.sandbox); } catch (e) { /* best-effort */ }
    sb.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: sb.sandbox.tripDraftScenario,
      calculate: sb.sandbox.calculateScenario
    };
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { origin: 'Sierra', activity: 'hike', durationDays: 1 } });
    const html = slot._innerHTML;
    const mini = html.slice(html.indexOf('widget-mini-preview'), html.indexOf('class="ht-root"'));
    t.assert(/ L\/h/.test(mini), 'mini shows the pace');
    // The scenario label embeds the pace; after dedupe only the line beside the
    // headline should carry "L/h" (the copy inside the label is dropped by
    // building the same text, so a pace that renders with one decimal — 1.2 L/h
    // — dedupes exactly like one with two).
    const paceMatches = mini.match(/[0-9][.,][0-9]{1,2} L\/h/g) || [];
    t.assert(paceMatches.length === 1, 'pace appears exactly once in the mini (got ' + paceMatches.length + ': ' + paceMatches.join(' | ') + ')');
    t.assert(/total/.test(mini), 'scenario mini flags the trip total');
  });

  await tester.group('dashboard scenario drives the compact card + mini and swaps the badge', (t) => {
    // User request: the dashboard scenario's settings persist and the normal
    // widget (and mini) reflect the SAME scenario; the weather demo badge is
    // replaced by a "Your scenario" pill on the dashboard.
    //
    // Part B: the card no longer rebuilds a scenario from a raw saved object —
    // it reads the ONE shared scenario (`dashboardScenario`) over the draft and
    // the profile, so the panel and the card answer one question one way.
    const storage = {
      td_hydration_scenario: JSON.stringify({ activity: 'walk', intensity: 'easy', temperature: 'cool' }),
      td_user_profile: JSON.stringify({ weight: 55 }),
    };
    const sb = buildSandbox({ storage: storage });
    sb.sandbox.window.NUTRITION_CONFIG = {
      intensity: { rates: {
        low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
        standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
        aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 }
      } },
      environment: { tiers: [
        { tempC: 35, envMult: 1.5, exclusive: false },
        { tempC: 28, envMult: 1.3, exclusive: false },
        { tempC: 25, envMult: 1.1, exclusive: true }
      ] },
      electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
      human: { restWater: 0.6, restCal: 1 },
      dog: { restWater: 0.9, restCal: 1.6 },
      consumables: { kcalPerKg: 4000 }
    };
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {});
    // The SAME builder the panel runs: stored patch over the draft + profile.
    const expected = sb.sandbox.calculateScenario(sb.sandbox.dashboardScenario({}));
    t.assert(new RegExp('data-bind="ht-amt">' + expected.totalWater.toFixed(1) + '<').test(slot._innerHTML),
      'compact card shows the shared dashboard scenario (' + expected.totalWater.toFixed(1) + ' L)');
    t.assert(slot._innerHTML.indexOf('>per day<') !== -1,
      'compact card states the scenario per day (this card is a dashboard card)');
    const mini = slot._innerHTML.slice(slot._innerHTML.indexOf('widget-mini-preview'), slot._innerHTML.indexOf('class="ht-root"'));
    t.assert(new RegExp('class="ht-mini-fig"><span class="ht-mini-fig-num">'
        + expected.totalWater.toFixed(1) + '</span><span class="ht-mini-fig-unit">L</span>').test(mini),
      'mini headline reflects the same scenario');
    t.assert(mini.indexOf('per day') !== -1, 'mini flags the scenario as a per-day figure');
    // Badge swap: dashboard + a dialled scenario → "Your scenario" pill, never
    // the weather demo badge.
    t.assert(slot._innerHTML.indexOf('ht-scenario-badge') !== -1 &&
      slot._innerHTML.indexOf('Your scenario') !== -1,
      'dashboard: "Your scenario" badge replaces the demo pill');
    t.assert(slot._innerHTML.indexOf('data-gp-action="demo-api-keys"') === -1,
      'dashboard: no weather demo-data badge element when a scenario exists (CSS rules may still reference the class)');
  });

  // ONE PLAN ON BOTH SURFACES (user request 2026-11-22): once a trip is
  // deployed the card must state the plan the TRIP states — the frozen plan the
  // planner, the Gear Pack and the Active Trip already read — not the dialled
  // dashboard sandbox. Before this, a started trip's card could quote a
  // "what if" total while every other surface quoted the plan it deployed.
  await tester.group('a deployed trip makes the dashboard card state the trip plan', (t) => {
    const storage = {
      // A dialled scenario that DISAGREES with the frozen plan, so the assertion
      // can tell which one the card chose.
      td_hydration_scenario: JSON.stringify({ activity: 'run', intensity: 'high', temperature: 'hot' }),
      td_user_profile: JSON.stringify({ weight: 55 }),
    };
    const sb = buildSandbox({ storage: storage });
    sb.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
    loadWidget(sb.sandbox);
    const live = sb.sandbox.calculateScenario(sb.sandbox.tripDraftScenario({}));
    // The plan this trip started with.
    const frozen = Object.assign({}, live, {
      totalWater: Math.round((live.totalWater + 3.3) * 10) / 10,
      // …and the PACKED figure the orb now states, so the two plans differ in
      // the number the card actually prints.
      resupply: Object.assign({}, live.resupply, {
        waterPackedL: Math.round((Number(live.resupply && live.resupply.waterPackedL) + 3.3) * 10) / 10
      })
    });
    const stamp = 1700000000000;
    storage.mission_deployed_at = String(stamp);
    // The snapshot's current SHAPE (the whole plan; older shapes are ignored by
    // `frozenTripResult`), READ from the service rather than hardcoded: a
    // hardcoded 3 outlived the v3 → v4 bump and this fixture silently stopped
    // being a snapshot the card would honour.
    const snapV = sb.sandbox.FROZEN_PLAN_VERSION || sb.sandbox.window.FROZEN_PLAN_VERSION || 4;
    storage.td_hnp_frozen_plan = JSON.stringify({ v: snapV, deployStamp: stamp, at: stamp + 500, result: frozen });

    const dialled = sb.sandbox.calculateScenario(sb.sandbox.dashboardScenario({}));
    t.assert(dialled.totalWater.toFixed(1) !== frozen.totalWater.toFixed(1),
      'precondition: the dialled scenario (' + dialled.totalWater.toFixed(1)
        + ' L) disagrees with the frozen plan (' + frozen.totalWater.toFixed(1) + ' L)');

    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {});
    const html = slot._innerHTML;
    t.assert(new RegExp('data-bind="ht-amt">' + num1(cardWaterL(frozen)) + '<').test(html),
      'the dashboard card states the trip plan (' + num1(cardWaterL(frozen)) + ' L, got '
        + JSON.stringify((html.match(/data-bind="ht-amt">([^<]*)/) || [])[1] || null) + ')');
    t.assert(!new RegExp('data-bind="ht-amt">' + num1(cardWaterL(dialled)) + '<').test(html),
      'and not the dialled scenario (' + dialled.totalWater.toFixed(1) + ' L) while a trip is running');
    const mini = html.slice(html.indexOf('widget-mini-preview'), html.indexOf('class="ht-root"'));
    t.assert(mini.indexOf('total') !== -1 && mini.indexOf('per day') === -1,
      'the plan is a trip total on the card too, not a per-day figure');

    // In the Active Trip the same plan answers, so both surfaces agree in place.
    sb.sandbox.window.globalShellMode = { currentMode: 'deployed' };
    const activeSlot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(activeSlot, {});
    t.assert(new RegExp('data-bind="ht-amt">' + num1(cardWaterL(frozen)) + '<').test(activeSlot._innerHTML),
      'the Active Trip card states the same plan (one number, two surfaces)');
  });

  await tester.group('live sync: td:hydration-changed re-mounts the card with the new scenario', (t) => {
    // User request: "sync both in real time, not just when we refresh the
    // app". The scenario service emits td:hydration-changed on every write; the
    // compact card must follow WITHOUT a remount/refresh, by re-reading the
    // shared scenario.
    const storage = {
      td_hydration_scenario: JSON.stringify({ activity: 'walk', intensity: 'easy', temperature: 'cool' }),
    };
    const sb = buildSandbox({ storage: storage });
    sb.sandbox.window.NUTRITION_CONFIG = {
      intensity: { rates: {
        low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
        standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
        aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 }
      } },
      environment: { tiers: [
        { tempC: 35, envMult: 1.5, exclusive: false },
        { tempC: 28, envMult: 1.3, exclusive: false },
        { tempC: 25, envMult: 1.1, exclusive: true }
      ] },
      electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
      human: { restWater: 0.6, restCal: 1 },
      dog: { restWater: 0.9, restCal: 1.6 },
      consumables: { kcalPerKg: 4000 }
    };
    loadWidget(sb.sandbox);

    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {});
    const calcA = sb.sandbox.calculateScenario(sb.sandbox.dashboardScenario({}));
    t.assert(new RegExp('data-bind="ht-amt">' + num1(cardWaterL(calcA)) + '<').test(slot._innerHTML),
      'precondition: card shows scenario A (' + num1(cardWaterL(calcA)) + ' L, got '
        + JSON.stringify((slot._innerHTML.match(/data-bind="ht-amt">([^<]*)/) || [])[1] || null) + ')');

    // The panel writes scenario B through the service, then announces it.
    storage.td_hydration_scenario = JSON.stringify({ activity: 'hike', intensity: 'high', temperature: 'hot' });
    const calcB = sb.sandbox.calculateScenario(sb.sandbox.dashboardScenario({}));
    sb.emitDoc('td:hydration-changed');

    t.assert(new RegExp('data-bind="ht-amt">' + num1(cardWaterL(calcB)) + '<').test(slot._innerHTML),
      'card follows the announced scenario live (' + num1(cardWaterL(calcB)) + ' L, no refresh; got '
        + JSON.stringify((slot._innerHTML.match(/data-bind="ht-amt">([^<]*)/) || [])[1] || null) + ')');
    t.assert(!new RegExp('data-bind="ht-amt">' + num1(cardWaterL(calcA)) + '<').test(slot._innerHTML),
      'the previous scenario total is gone from the card');
    const miniB = slot._innerHTML.slice(slot._innerHTML.indexOf('widget-mini-preview'), slot._innerHTML.indexOf('class="ht-root"'));
    t.assert(new RegExp('class="ht-mini-fig"><span class="ht-mini-fig-num">'
        + num1(cardWaterL(calcB)) + '</span><span class="ht-mini-fig-unit">L</span>').test(miniB),
      'mini preview follows the announced scenario live too');
    t.assert(slot._innerHTML.indexOf('ht-scenario-badge') !== -1,
      'dashboard badge still shows "Your scenario" after the live sync');
  });

  // User report 2026-11: Water Carry raised to 1.0 L in the planner (+) while
  // the collapsed card still said 0.70 L. The card read the engine's
  // recommendation and never the amount the person chose. Those stepped amounts
  // have ONE writer (the planner, under `td_hnp_plan_adjust`), so the card reads
  // that record and re-mounts when the press announces the change.
  await tester.group('stepped Water Carry / tabs drive the card (td_hnp_plan_adjust)', (t) => {
    const storage = {
      td_hydration_scenario: JSON.stringify({ activity: 'hike', intensity: 'easy', temperature: 'cool' }),
    };
    const sb = buildSandbox({ storage: storage });
    sb.sandbox.window.NUTRITION_CONFIG = {
      intensity: { rates: {
        low: { hWR: 3.5, dWR: 5, hCR: 3.5, dCR: 4.5 },
        standard: { hWR: 5, dWR: 8, hCR: 5.5, dCR: 7 },
        aerobic: { hWR: 8, dWR: 12, hCR: 10, dCR: 12 }
      } },
      environment: { tiers: [
        { tempC: 35, envMult: 1.5, exclusive: false },
        { tempC: 28, envMult: 1.3, exclusive: false },
        { tempC: 25, envMult: 1.1, exclusive: true }
      ] },
      electrolyte: { intenseHeatEnvMult: 1.4, intenseHeatTabsPerL: 2, normalTabsPerL: 1.5 },
      human: { restWater: 0.6, restCal: 1 },
      dog: { restWater: 0.9, restCal: 1.6 },
      consumables: { kcalPerKg: 4000 }
    };
    // The plan's trip bucket, as the planner keys its stepped amounts.
    sb.sandbox.window.MealLibrary = { surfaceTripKey() { return 'trip:1'; } };
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {});
    const calc = sb.sandbox.calculateScenario(sb.sandbox.dashboardScenario({}));
    const days = Math.max(1, Number(calc.tripDays) || 1);
    const engineShown = Math.round((Number(calc.totalWater) || 0) / days * 10) / 10;

    // The planner's + steps Water Carry to 1.0 L (tabs to 5) and announces it.
    storage.td_hnp_plan_adjust = JSON.stringify({ 'trip:1': { water: 1, tabs: 5 } });
    sb.emitDoc('td:hnp-plan-adjust-changed');
    const shown = Math.round((1 / days) * 10) / 10;
    // Stated through the card's OWN formatter (the same `_volumeParts` pair the
    // mini and the orb both render), so the assertion is about the number, not
    // about how many decimals a locale happens to print.
    const parts = sb.sandbox._volumeParts(shown);
    const engineParts = sb.sandbox._volumeParts(engineShown);
    const mini = slot._innerHTML.slice(slot._innerHTML.indexOf('widget-mini-preview'), slot._innerHTML.indexOf('class="ht-root"'));
    t.assert(mini.indexOf('ht-mini-fig-num">' + parts.amount + '<') !== -1,
      'the mini states the amount the planner now says (' + parts.amount + ' L) — got "'
        + ((mini.match(/ht-mini-fig-num">([^<]*)/) || [])[1] || 'none') + '"');
    t.assert(slot._innerHTML.indexOf('data-bind="ht-amt">' + parts.amount + '<') !== -1,
      'and the orb states the same figure (one plan, one number)');
    if (engineShown !== shown) {
      t.assert(mini.indexOf('ht-mini-fig-num">' + engineParts.amount + '<') === -1,
        'the engine\u2019s own figure (' + engineParts.amount + ' L) is gone from the collapsed card');
    }
    t.assert(mini.indexOf('· ' + Math.round(5 / days) + ' tabs') !== -1,
      'and the tab count follows the stepped amount too (got "'
        + ((mini.match(/· ([0-9]+) tabs/) || [])[1] || 'none') + '" tabs)');
  });

  await tester.group('compact view keeps detailed inspector metrics out', (t) => {
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    ['ht-rate', 'ht-lytes', 'ht-src', 'ht-food', 'ht-protein'].forEach(function (key) {
      t.assert(slot._innerHTML.indexOf('data-bind="' + key + '"') === -1,
        key + ' is reserved for the full detail view');
    });
  });

  await tester.group('mount renders hydration values from draft intensity', (t) => {
    const sb = buildSandbox({ storage: { 'td_shell_designer_draft': '{"origin":"Test","intensity":"high","activity":"Hiking"}' } });
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    // high + Hiking + crew defaults to 'Solo' → (5.5 + 0.5) × 0.85 = 5.1 L/day.
    t.assert(/data-bind="ht-amt">5\.1</.test(slot._innerHTML), 'water amount rendered (5.1 L)');
    t.assert(slot._innerHTML.includes('--ht-water-pct:85%'), 'water orb receives an intensity-derived fill level');
    t.assert(slot._innerHTML.includes('High exertion'), 'intensity label remains visible');
  });

  // Canonical draft-key contract: TripDesignerView pins the draft key at
  // window.__tdDesignerDraftKey and ActiveTripView mirrors it as
  // window.AT_DRAFT_KEY. A widget that hardcodes the 'td_shell_designer_draft'
  // literal silently reads an EMPTY draft whenever that pin moves — this is
  // the regression guard for the resolved key.
  await tester.group('draft key resolves through the canonical override (AT_DRAFT_KEY)', (t) => {
    const draft = '{"origin":"Test","intensity":"high","activity":"Hiking"}';
    const sb = buildSandbox({ storage: { 'td_alt_draft_key': draft } });
    sb.sandbox.window.AT_DRAFT_KEY = 'td_alt_draft_key';
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    // Same draft, different key → the same 5.1 L/day target as the default-key group.
    t.assert(/data-bind="ht-amt">5\.1</.test(slot._innerHTML),
      'draft stored under window.AT_DRAFT_KEY is read (water 5.1 L)');
    t.assert(slot._innerHTML.includes('High exertion'), 'override-key draft still drives the intensity label');
  });

  await tester.group('draft key resolves through window.__tdDesignerDraftKey', (t) => {
    const draft = '{"origin":"Test","intensity":"high","activity":"Hiking"}';
    const sb = buildSandbox({ storage: { 'td_pinned_draft_key': draft } });
    sb.sandbox.window.__tdDesignerDraftKey = 'td_pinned_draft_key';
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    t.assert(/data-bind="ht-amt">5\.1</.test(slot._innerHTML),
      'draft stored under window.__tdDesignerDraftKey is read (water 5.1 L)');
  });

  await tester.group('fuel figure scales with nutrition intensity, with no invented protein', (t) => {
    const renderCals = (draft) => {
      const sb = buildSandbox({});
      loadWidget(sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
      const match = /data-bind="ht-cals">([\d,]+)</.exec(slot._innerHTML);
      return match ? Number(match[1].replace(/,/g, '')) : 0;
    };
    const low = renderCals({ intensity: 'low' });
    const mod = renderCals({ intensity: 'mod' });
    const high = renderCals({ intensity: 'high' });
    t.assert(low > 0 && low < mod, `low fuel load (${low} kcal) < mod (${mod} kcal)`);
    t.assert(mod < high, `mod fuel load (${mod} kcal) < high (${high} kcal)`);
    const fuelHtml = (() => {
      const s = buildSandbox({});
      loadWidget(s.sandbox);
      const sl = buildMockSlot();
      s.sandbox.window.mountHydrationTrackerWidget(sl, { draft: { intensity: 'mod' } });
      return sl._innerHTML;
    })();
    t.assert(fuelHtml.indexOf('energy load') === -1,
      'no unbacked "N% energy load" claim');
    // Same trim as the planner's trip estimate: the decorative bar and its
    // percentage scale are gone; protein rides the kcal figure instead.
    // The protein caption is GONE (user report 2026-11-20: "remove the made up
    // protein row") — this file derived 15% of the calorie figure and printed it
    // as the trip's requirement.
    t.assert(fuelHtml.indexOf('protein') === -1 && fuelHtml.indexOf('ht-fuel-caption') !== -1,
      'the caption keeps the total/per-day word and states no protein (got '
        + ((fuelHtml.match(/<div class="ht-fuel">[\s\S]*?<\/div><\/div>/) || [''])[0]) + ')');
  });

  await tester.group('one water figure: the mini headline and the orb agree', (t) => {
    // The collapsed line printed the RAW litres (`4.4 L`) over an orb that
    // printed the formatted amount (`4,4` in a comma-decimal locale) — one
    // card, one figure, two spellings. Both now read the same formatted pair.
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { intensity: 'high', activity: 'Hiking' } });
    const html = slot._innerHTML;
    const orb = /data-bind="ht-amt">([^<]*)</.exec(html);
    const orbUnit = /class="ht-unit">([^<]*)</.exec(html);
    const fig = /class="ht-mini-fig"><span class="ht-mini-fig-num">([^<]*)<\/span><span class="ht-mini-fig-unit">([^<]*)<\/span>/.exec(html);
    t.assert(orb && orb[1] && fig && fig[1],
      'both the orb and the mini headline state a water amount (got '
        + JSON.stringify([orb && orb[1], fig && fig[1]]) + ')');
    t.assert(fig[1] === orb[1] && fig[2] === (orbUnit && orbUnit[1]),
      'and the mini reuses the orb\u2019s own formatted pair (mini "' + fig[1] + ' ' + fig[2]
        + '" vs orb "' + orb[1] + ' ' + (orbUnit && orbUnit[1]) + '")');
  });

  await tester.group('the collapsed card leads with a figure, not a scale-less percentage', (t) => {
    // The old headline was `{n}%` fed by the orb\u2019s decorative fill (pace × 100,
    // floored at 20), so the biggest thing on a collapsed card read as progress
    // against the plan while measuring nothing. It is the volume now, and the
    // progress bar that drew the same fill is gone with its shimmer.
    t.assert(mjsSrc.indexOf('ht-mini-pct') === -1 && mjsSrc.indexOf('ht-mini-bar') === -1,
      'the percentage headline and the never-visible mini bar are gone from the source');
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { intensity: 'mod', activity: 'Hiking' } });
    // The markup, not the injected stylesheet: the widget ships its CSS in a
    // <style> block inside the slot, and that text mentions percentages.
    const figMarkup = (slot._innerHTML.match(/<span class="ht-mini-fig">[\s\S]*?<\/span><\/span>/) || [''])[0];
    t.assert(figMarkup && !/%/.test(figMarkup) && /[0-9]/.test(figMarkup),
      'the headline is a figure, not a bare percentage (got "' + figMarkup + '")');
    t.assert(/class="ht-mini-label">[0-9][.,][0-9]+ L\/h/.test(slot._innerHTML),
      'the line beside the figure states the pace it was derived from');
  });

  await tester.group('the card\u2019s lower stack: doors look like doors, facts look like facts', (t) => {
    // The meals and pack lines are the same kind of thing — doorways — and only
    // the meals row used to carry the ›. The consumption line is a fact with
    // nothing behind it, so it must NOT look like either of them.
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { activity: 'hike', durationDays: 1 } });
    const html = slot._innerHTML;
    // The meal doorway's markup lives in the shared doorway module, so the two
    // halves of this rule are checked where each is actually written.
    t.assert(/<span class="ht-meals-chev" aria-hidden="true">›<\/span>/.test(mealPlanDoorwaySrc)
      && /<span class="ht-pack-chev" aria-hidden="true">›<\/span>/.test(mjsSrc),
      'both doorways end in the same › (the pack row was tappable without one)');
    // Rendered form, whatever this sandbox\u2019s seams allow: the pack row only
    // exists with a pack to speak about, but when it is there it is a doorway.
    if (html.indexOf('data-ht-pack-link') !== -1) {
      t.assert(html.slice(html.indexOf('data-ht-pack-link')).indexOf('ht-pack-chev') !== -1,
        'the rendered pack doorway carries its chevron');
    }
    // The SUMMARY chip stays a fact (no chevron, no pointer). The ACTIVE-TRIP
    // count is the card's On-trail door (user request 2026-11: a simpler second
    // surface to log water and meals), so it carries both — and only it.
    t.assert(/\.htw-consumption-row\{cursor:default\}/.test(mjsSrc)
      && /\.htw-consumption-row--log\{cursor:pointer/.test(mjsSrc)
      && /data-ht-on-trail="1"/.test(mjsSrc)
      && /htw-consume-chev/.test(mjsSrc),
      'the summary row is a fact; the on-trip count is the On-trail door');
    // One geometry for the three rows. The scenario caption is GONE (user
    // request 2026-11-22: hide it), and its rules went with it — a dead rule is
    // how a removed element comes back.
    t.assert(mjsSrc.indexOf('ht-intensity') === -1,
      'the scenario caption and its styles are no longer rendered or shipped');
    t.assert(mjsSrc.indexOf('.ht-meals,.ht-pack-status,.htw-consumption-row{display:flex') !== -1,
      'the three rows share one box rule');
    t.assert(mjsSrc.indexOf('.ht-meals-ico,.ht-pack-ico,.htw-consume-ico{display:inline-flex') !== -1,
      'and one icon slot, so their text starts on the same x');
  });

  await tester.group('the on-trail log row waits for a started trip', (t) => {
    // User request 2026-11-20: "don't show the log row if the trip hasn't
    // started". The shell mode only says which screen is up — a deployed-mode
    // card with no start recorded was offering to log a day that was not
    // happening.
    const sbPre = buildSandbox({ storage: { 'td_shell_mode': 'deployed' } });
    loadWidget(sbPre.sandbox);
    const slotPre = buildMockSlot();
    sbPre.sandbox.window.mountHydrationTrackerWidget(slotPre, { draft: { activity: 'hike', durationDays: 1 } });
    t.assert(slotPre._innerHTML.indexOf('class="ht-trail"') === -1,
      'no on-trail block before the trip starts (got ' + slotPre._innerHTML.slice(0, 160) + ')');
    const sbLive = buildSandbox({ storage: {
      'td_shell_mode': 'deployed',
      'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' }),
    } });
    loadWidget(sbLive.sandbox);
    const slotLive = buildMockSlot();
    sbLive.sandbox.window.mountHydrationTrackerWidget(slotLive, { draft: { activity: 'hike', durationDays: 1 } });
    t.assert(slotLive._innerHTML.indexOf('class="ht-trail"') !== -1,
      'and it appears once the trip is active');
    // The row asks when today's plan has nothing logged (user request
    // 2026-11-21: "mention something about, do you want to log something?").
    t.assert(mjsSrc.indexOf("_t('widget.hydration.wantToLog', 'Want to log something?')") !== -1,
      'the log row carries the invitation copy');
    t.assert(/\.htw-consume-count\{min-width:0;flex:1\}/.test(mjsSrc),
      'the invitation rides the same bound count node, so a repaint cannot split them');
  });

  // Once a drink is in the log the water card carries its take-back beside the
  // Log chip (user request 2026-12-04).
  await tester.group('a logged drink puts a stroke undo beside the Log chip', (t) => {
    const sb = buildSandbox({ storage: {
      'td_shell_mode': 'deployed',
      'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' })
    } });
    sb.sandbox.window.atTimelineNextIntake = function () {
      return [{ at: Date.now() + 47 * 60000, kind: 'water', amountMl: 400,
        label: 'Recommended · Drink 400 ml', key: 'advice-water-1-400' }];
    };
    sb.sandbox.window.HydrationAndNutritionTrackerPanel = { itemsFor: function () { return []; } };
    sb.sandbox.window.JournalService = {
      readIntake: function () { return [{ kind: 'water', amountMl: 400, source: 'onTrail', label: 'Water used' }]; },
      readIntakeFoodGrams: function () { return 0; }
    };
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { activity: 'hike', durationDays: 1 } });
    const html = slot._innerHTML;
    t.assert(html.indexOf('data-ht-next="water"') !== -1, 'the water advice card renders (got ' + html.slice(0, 200) + ')');
    // The card's own summary rides the dialog module, which this sandbox strips,
    // so the rendered take-back is asserted by its source seam beside the Log
    // chip and its wiring; the markup itself is pinned in the dialog suite.
    t.assert(/\+ \(\(isWater && _waterLogged\(s\)\) \? _nextUndoHtml\(\) : ''\)/.test(mjsSrc),
      'a logged drink puts the take-back beside the Log chip');
    t.assert(/function _nextUndoHtml\(\)/.test(mjsSrc)
      && /data-ht-next-undo="1"/.test(mjsSrc),
      'as a stroke-arrow button with its own door');
  });

  // User request 2026-11-25: a started trip needs a different layout from the
  // briefing. What is NEXT and when, what is LEFT, how to restock — and the
  // meal's steps when the next recommendation is a meal that has them.
  await tester.group('on trail the card leads with the next advice, not the pack', (t) => {
    const sb = buildSandbox({ storage: {
      'td_shell_mode': 'deployed',
      'td_active_trip_confirm_state': JSON.stringify({ tripState: 'active' })
    } });
    const now = Date.now();
    sb.sandbox.window.atTimelineNextIntake = function () {
      return [
        { at: now + 47 * 60000, kind: 'water', amountMl: 400, label: 'Recommended · Drink 400 ml and take a 10 min break', key: 'advice-water-1-400' },
        { at: now + 44 * 60000, kind: 'food', amountMl: 0, label: 'Recommended · Eat Muesli, cold-soak and take a 10 min break', key: 'advice-food-2-0' }
      ];
    };
    sb.sandbox.window.HydrationAndNutritionTrackerPanel = {
      itemsFor: function () { return [{ name: 'Muesli, cold-soak', isMeal: true }]; },
      mealStepsFor: function (name) { return name === 'Muesli, cold-soak' ? 3 : 0; },
      openMealGuide: function () { return true; }
    };
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { activity: 'hike', durationDays: 1 } });
    const html = slot._innerHTML;
    t.assert(html.indexOf('class="ht-trail"') !== -1, 'a started trip gets the on-trail layout');
    t.assert(html.indexOf('class="ht-visual"') === -1 && html.indexOf('data-ht-pack-link') === -1,
      'the packing tiles and the gear-pack doorway are gone (they answer the briefing)');
    t.assert(html.indexOf('data-ht-next="water"') !== -1 && html.indexOf('data-ht-next="food"') !== -1,
      'the next water and food recommendations lead the card');
    t.assert(html.indexOf('Drink 400 ml and take a 10 min break') !== -1
      && html.indexOf('Eat Muesli, cold-soak and take a 10 min break') !== -1,
      'with the timeline’s own wording (got ' + html.slice(0, 120) + ')');
    t.assert(/in \d+ min · /.test(html), 'and when each is due');
    t.assert(/data-ht-steps="Muesli, cold-soak"/.test(html),
      'a meal recommendation with a guide offers Steps');
    // User request 2026-12-02: the advice cards carry the supply, so the loose
    // "what is left" line, the "Plan & portions" pill and the day's log row are
    // gone from this layout. The planner is still the widget's own expand
    // control, and the card IS the log door.
    t.assert(html.indexOf('data-ht-trail-more="1"') === -1 && html.indexOf('class="ht-trail-left"') === -1,
      'the planner pill and the separate left line are gone (the cards own both)');
    t.assert(/function _openTrackerFullPanel\(/.test(mjsSrc)
      && /globalOpenWidgetFullPanel\(/.test(mjsSrc),
      'while the full planner stays one press away on the widget chrome');
    t.assert(html.indexOf('data-ht-on-trail') === -1
      && html.indexOf('data-ht-next-group="water"') !== -1
      && html.indexOf('data-ht-next-group="meals"') !== -1,
      'the log door is the advice card itself, not a second row');
    // Nothing has been drunk yet, so the water card offers no take-back.
    t.assert(html.indexOf('data-ht-next-undo') === -1,
      'an unlogged day shows no undo beside the Log chip');
    // …and once a drink IS in the log, the stroke undo sits beside the Log chip
    // (user request 2026-12-04: "if logged water add a little stroke svg undo cta").
    t.assert(/\(\(isWater && _waterLogged\(s\)\) \? _nextUndoHtml\(\) : ''\)/.test(mjsSrc),
      'the water card renders the take-back beside the Log chip, only when a drink is logged');
    t.assert(/var quickUndo = target\.closest\('\[data-ht-quick-undo\]'\) \|\| target\.closest\('\[data-ht-next-undo\]'\)/.test(mjsSrc),
      'and the press is wired to the same undo as the menu');
    t.assert(/\.ht-next-undo\{[^}]*width:44px/.test(mjsSrc),
      'as a real 44px target, not a badge');
    // The kcal figure the left line used to state rides the food card's caption:
    // the card's own scenario total minus the dialog's eaten energy — one
    // subtraction over two seams, never a second plan. (The sandbox strips the
    // dialog's import, so the runtime line is asserted by its source seam.)
    t.assert(mjsSrc.indexOf("_t('widget.hydration.meterKcal', '{n} kcal left')") !== -1,
      'the food card states the kcals left in its caption');
    t.assert(/kcalTotal - \(Number\(s && s\.kcalLogged\) \|\| 0\)/.test(mjsSrc),
      'subtracting what the consumption store records as eaten');
    t.assert(mjsSrc.indexOf('_onTrailHtml(nData)') !== -1
      && mjsSrc.indexOf('_supplyMeterHtml(leftL, carry, ask, low)') !== -1,
      'from the scenario figure the card already shows (one kcal reading)');
    // ── THE SUPPLY METER (user request 2026-12-02) ──
    // The track is the carried supply, the fill is what is left and the hatched
    // slice is the portion the press would take — the bar answers "this is your
    // water, drink this part" without a planner trip.
    t.assert(/function _supplyMeterHtml\(left, total, ask, low\)/.test(mjsSrc)
      && /\.ht-meter-fill\{position:absolute/.test(mjsSrc)
      && /\.ht-meter-ask\{position:absolute/.test(mjsSrc),
      'each card draws a fill for what is left and an ask slice for the portion');
    t.assert(/function _askedLitres\(title\)/.test(mjsSrc)
      && /ml\b/.test(mjsSrc.slice(mjsSrc.indexOf('function _askedLitres'), mjsSrc.indexOf('function _askedLitres') + 400)),
      'the asked portion is read from the advice wording ("Drink 400 ml")');
    t.assert(html.indexOf('aria-label="Log Drink 400 ml and take a 10 min break as taken') !== -1,
      'and the meter\u2019s figures ride the button\u2019s accessible name');
    // Running low names the resupply that fixes it, from the user's own tagged
    // stops (the store resolves the route; this only picks the one ahead).
    t.assert(/function _nextResupplyLabel\(\)/.test(mjsSrc)
      && /WC\.resupplyPlanFor\(readTripDraft\(\)\)/.test(mjsSrc)
      && /widget\.hydration\.lowResupply/.test(mjsSrc)
      && /widget\.hydration\.lowNoResupply/.test(mjsSrc),
      'a low card names the next planned resupply, or says none is tagged');
    t.assert(mjsSrc.indexOf("document.addEventListener('td:hnp-consumption-changed'") !== -1,
      'and a log or a refill re-mounts the card, so the figure moves with the press');

    // THE BAR NEEDS A TOTAL, and the pack supplies it when the plan cannot
    // (user report 2026-12-04: the card read "0,00 L of 0,00 L in pack" and
    // drew no progress bar over a packed Water Carry 1,0 L). The panel answers
    // the pack's figure through `planWaterCarryL`; the card draws the bar and
    // states the same litres.
    sb.sandbox.window.HydrationAndNutritionTrackerPanel.planWaterCarryL = function () { return 1; };
    const slotPack = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotPack, { draft: { activity: 'hike', durationDays: 1 } });
    const packHtml = slotPack._innerHTML;
    t.assert(/data-ht-meter data-ht-left="1" data-ht-total="1"/.test(packHtml),
      'the carried litre draws the bar (got '
        + (packHtml.match(/data-ht-meter[^>]*/) || ['no meter'])[0] + ')');
    t.assert(packHtml.indexOf('data-ht-meter-cap') !== -1
      && packHtml.indexOf(' of 1 L in pack') !== -1,
      'and the caption states the same litre')
    sb.sandbox.window.HydrationAndNutritionTrackerPanel.planWaterCarryL = function () { return 0; };

    // THE PACK'S OWN LITRE WINS (user report 2026-12-04: the caption said
    // "1,0 L of 1,0 L in pack" while the pack held 1,2 L). The day's rows are
    // not the bottle in the bag; the pack's published figure is.
    sb.sandbox.window.HydrationAndNutritionTrackerPanel.planWaterCarryL = function () { return 1; };
    sb.sandbox.window.gearPackChecklistProgress = { carriedWaterL: function () { return 1.2; } };
    const slotPack2 = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotPack2, { draft: { activity: 'hike', durationDays: 1 } });
    const pack2Html = slotPack2._innerHTML;
    t.assert(/data-ht-meter data-ht-left="1\.2" data-ht-total="1\.2"/.test(pack2Html),
      'the pack\u2019s litres draw the bar (got '
        + (pack2Html.match(/data-ht-meter[^>]*/) || ['no meter'])[0] + ')');
    t.assert(/of 1[.,]2 L in pack/.test(pack2Html),
      'and the caption states the same bottle, not the day\u2019s rows');

    // …AND THE DOG'S BOTTLE IS IN THAT BAG (user report 2026-12-05: "we need to
    // count the dog water too here"): the card read "4,3 L of 4,3 L in pack"
    // while the pack also carried a Pet Water row. The bridge answers the whole
    // bag, and the caption + bar state it.
    sb.sandbox.window.gearPackChecklistProgress = {
      carriedWaterL: function () { return 4.3; },
      carriedWaterWithPetL: function () { return 4.4; }
    };
    const slotPet = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotPet, { draft: { activity: 'hike', durationDays: 1 } });
    const petHtml = slotPet._innerHTML;
    t.assert(/data-ht-meter data-ht-left="4\.4" data-ht-total="4\.4"/.test(petHtml),
      'the card counts the pet water in the bag (got '
        + (petHtml.match(/data-ht-meter[^>]*/) || ['no meter'])[0] + ')');
    t.assert(/of 4[.,]4 L in pack/.test(petHtml),
      'and the caption states the same bottle, dog water included');
    delete sb.sandbox.window.gearPackChecklistProgress;
    delete sb.sandbox.window.gearPackChecklistProgress;
    sb.sandbox.window.HydrationAndNutritionTrackerPanel.planWaterCarryL = function () { return 0; };

    // A meal with NO steps must not offer a dead Steps door.
    sb.sandbox.window.HydrationAndNutritionTrackerPanel.mealStepsFor = function () { return 0; };
    const slot2 = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot2, { draft: { activity: 'hike', durationDays: 1 } });
    t.assert(slot2._innerHTML.indexOf('data-ht-steps') === -1,
      'no Steps button when the meal has no step-by-step');
  });

  await tester.group('the drink cell itself previews the water it spends', (t) => {
    // User request 2026-12-04: "show the progress bar full but when we hover
    // over the drink cell we reduce it so the user knows that if he clicks we
    // will reduce the amount of water". The preview used to listen only to the
    // quick-menu amounts, so the control that actually logs showed nothing.
    const start = mjsSrc.indexOf('function _previewQuickAmount');
    const end = mjsSrc.indexOf('/** Close every quick menu', start);
    const src = mjsSrc.slice(start, end > start ? end : start + 4000);
    const preview = new Function('_t', '_volumeText', src + '\nreturn _previewQuickAmount;')(
      (k, fb) => fb,
      (n) => String(Math.round(Number(n) * 10) / 10).replace('.', ',') + ' L');

    const meter = {
      cls: new Set(),
      style: { vals: {}, setProperty(k, v) { this.vals[k] = v; } },
      classList: {
        add(c) { meter.cls.add(c); },
        remove(c) { meter.cls.delete(c); },
      },
      getAttribute(k) { return k === 'data-ht-left' ? '1' : (k === 'data-ht-total' ? '1' : null); },
    };
    const cap = { textContent: '1,0 L of 1,0 L in pack' };
    const card = {
      querySelector(sel) {
        return sel === '[data-ht-meter]' ? meter : (sel === '[data-ht-meter-cap]' ? cap : null);
      },
    };
    const cell = {
      getAttribute(k) { return k === 'data-ht-next-ml' ? '400' : null; },
      contains() { return false; },
      closest(sel) {
        if (sel === '[data-ht-quick-ml]') return null;
        if (sel === '[data-ht-next-ml]') return cell;
        if (sel === '.ht-next') return card;
        return null;
      },
    };
    preview({ target: cell }, true);
    t.assert(meter.cls.has('is-preview') && meter.style.vals['--ht-preview-w'] === '60.0%',
      'hovering the drink cell shrinks the bar to what it would hold (got '
        + meter.style.vals['--ht-preview-w'] + ')');
    t.assert(cap.textContent.indexOf('0,6 L') !== -1,
      'and the caption names the water that would be left (got ' + cap.textContent + ')');
    preview({ target: cell, relatedTarget: null }, false);
    t.assert(!meter.cls.has('is-preview') && cap.textContent === '1,0 L of 1,0 L in pack',
      'leaving the cell puts the full bottle back');
  });

  await tester.group('reduced-motion CSS disables decorative animation', (t) => {
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc), 'reduced-motion media query exists');
    t.assert(/\.ht-water-fill,\.ht-water-fill::before\{animation:none!important\}/.test(mjsSrc),
      'reduced-motion disables the water fill (the fuel bar it also named is gone)');
  });

  await tester.group('weather conditions scale hydration and fuel targets', (t) => {
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);

    // A WALK is a LOW-effort trip (the shared grade), so the base is 2.5 L and
    // the multiplier is solo (0.85). The fixture pairs the activity with the
    // grade that activity HAS: intensity is a written-through mirror, and a
    // fixture that graded a walk 'mod' was asserting the old mirror-wins rule
    // (audit 2026-09-20).
    // Warm weather (30°C) -> envMult 1.3 -> water increases from 2.1 L to 2.8 L
    const slotWarm = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotWarm, { draft: { intensity: 'low', activity: 'walk', crew: 'Solo', tempC: 30 } });
    t.assert(slotWarm._innerHTML.includes('Heat advisory · 30°C'), 'renders heat advisory label for 30°C');
    t.assert(/data-bind="ht-amt">2\.8</.test(slotWarm._innerHTML), 'water target scaled up for 30°C (2.8 L)');

    // Extreme heat (35°C) -> envMult 1.5
    const slotHot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotHot, { draft: { intensity: 'low', activity: 'walk', crew: 'Solo', tempC: 35 } });
    t.assert(slotHot._innerHTML.includes('Heat warning · 35°C'), 'renders heat warning label for 35°C');
    t.assert(/data-bind="ht-amt">3\.2</.test(slotHot._innerHTML), 'water target scaled up for 35°C (3.2 L)');

    // Weather service mock integration
    const sbWx = buildSandbox({});
    sbWx.sandbox.window.__tdWeatherService = {
      getWeatherData: function () { return { current: { temp: 32 } }; }
    };
    loadWidget(sbWx.sandbox);
    const slotWx = buildMockSlot();
    sbWx.sandbox.window.mountHydrationTrackerWidget(slotWx, { draft: { origin: 'Sierra Nevada', intensity: 'mod', activity: 'Walk', crew: 'Solo' } });
    t.assert(slotWx._innerHTML.includes('Heat advisory · 32°C'), 'resolves temperature from weather service and shows heat advisory');
  });

  await tester.group('active trip: compact card agrees with the full planner scenario', (t) => {
    // Deployed shell mode + the real shared HydrationScenario service wired
    // as window.HydrationScenarioCalculator (production: the full planner's
    // module block sets it). Same NUTRITION_CONFIG the Gear Pack tests use.
    const sb = buildSandbox({ storage: { 'td_shell_mode': 'deployed' } });
    sb.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
    try { vm.runInContext(stripEsm(hydrationScenarioSrc), sb.sandbox); } catch (e) { /* best-effort */ }
    sb.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: sb.sandbox.tripDraftScenario,
      calculate: sb.sandbox.calculateScenario
    };
    loadWidget(sb.sandbox);

    // Real trip draft (deployed): 1-day hike, mild temps, 68 kg profile.
    const draft = { origin: 'Sierra', activity: 'hike', durationDays: 1 };
    const expected = sb.sandbox.calculateScenario(sb.sandbox.tripDraftScenario(draft));
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });

    const totalW = expected.totalWater.toFixed(1);
    t.assert(new RegExp('data-bind="ht-amt">' + totalW + '<').test(slot._innerHTML),
      'AT card shows the trip-total water (' + totalW + ' L) — the SAME number as the full planner');
    t.assert(slot._innerHTML.indexOf('>total<') !== -1,
      'AT card labels the amount as total (not per day)');
    t.assert(slot._innerHTML.indexOf(' L/h') !== -1,
      'AT card shows the per-hour pace (L/h)');
    t.assert(slot._innerHTML.indexOf('>3.4<') === -1,
      'the generic 3.4 L daily heuristic is NOT shown in the active trip');
    t.assert(slot._innerHTML.indexOf('>per day<') === -1 && slot._innerHTML.indexOf('kcal / day') === -1,
      'per-day labels are not used in the active trip');
    const totalKcal = Math.round(expected.totalCalories).toLocaleString();
    t.assert(new RegExp('data-bind="ht-cals">' + totalKcal + '<').test(slot._innerHTML),
      'AT card fuel shows the trip total kcal (' + totalKcal + ')');
    t.assert(/class="ht-fuel-kg">≈ \d+(?:\.\d+)? kg</.test(slot._innerHTML),
      'and states the packed WEIGHT beside the kcal, in the unit the gear checklist uses'
        + ' (user report: "mentioned here the kgs or grams")');

    // Heuristic mode (dashboard, no live trip) still shows the daily
    // estimate, now explicitly labeled per day.
    const sbDash = buildSandbox({});
    loadWidget(sbDash.sandbox);
    const slotDash = buildMockSlot();
    sbDash.sandbox.window.mountHydrationTrackerWidget(slotDash);
    t.assert(slotDash._innerHTML.indexOf('>per day<') !== -1,
      'dashboard (no trip) labels the heuristic amount per day');
  });

  await tester.group('readiness: packed progress and ingredients to buy are stated on the dashboard card', (t) => {
    // User request 2026-11-20: the compact card answers "is it packed?" and
    // "do I still need to shop?" on EVERY surface. Both facts are other
    // owners' verdicts (the pack's sync state, the shopping list's projection);
    // the card only states them, so a wrong figure is that owner's bug, not a
    // second count built here.
    const draft = { activity: 'hike', durationDays: 2 };
    // A DASHBOARD sandbox (no deployed stamp) with the scenario bridge wired,
    // so "dashboard card" means what the user's dashboard mounts.
    const mountDashboard = function (extraStorage) {
      const s = buildSandbox({ storage: Object.assign(
        { 'td_shell_designer_draft': JSON.stringify(draft) }, extraStorage || {}) });
      s.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
      loadWidget(s.sandbox);
      s.sandbox.window.HydrationScenarioCalculator = {
        tripDraftScenario: s.sandbox.tripDraftScenario,
        readTripDraftScenario: s.sandbox.readTripDraftScenario,
        calculate: s.sandbox.calculateScenario
      };
      return s;
    };
    const sb = mountDashboard();
    const rows = sb.sandbox.deriveHydrationRows(sb.sandbox.calculateScenario(sb.sandbox.readTripDraftScenario()),
      function (k, f) { return f; });
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
    t.assert(slot._innerHTML.indexOf('data-ht-ready="packed"') !== -1,
      'the dashboard states how much of the plan is packed');
    t.assert(slot._innerHTML.indexOf('0/' + rows.length + ' packed') !== -1,
      'the figure is the pack\'s own verdict (0 of ' + rows.length + ' plan rows)');
    // The element, not the string: the widget injects its CSS into innerHTML.
    t.assert(slot._innerHTML.indexOf('data-ht-pack-link') === -1,
      'the Active Trip pack line stays AT-only — readiness carries the count here');

    // Gear Manager explicitly ON, one plan row ticked: the count is the pack's
    // ticks, not a percentage or a guess (the dashboard had no pack fact at all).
    const tickMap = {};
    tickMap[rows[0].name] = true;
    const ticked = mountDashboard({
      'plugin_gearManager': 'true',
      'td_gear_checklist': JSON.stringify(tickMap)
    });
    const slotTicked = buildMockSlot();
    ticked.sandbox.window.mountHydrationTrackerWidget(slotTicked, { draft: draft });
    t.assert(slotTicked._innerHTML.indexOf('1/' + rows.length + ' packed') !== -1,
      'Gear Manager on + one ticked row reads 1 of ' + rows.length + ' packed');

    // Gear Manager OFF: there is no pack for those rows to be in, so the card
    // says nothing about packing rather than "0 of N".
    const pluginOff = mountDashboard({ 'plugin_gearManager': 'false' });
    const slotPluginOff = buildMockSlot();
    pluginOff.sandbox.window.mountHydrationTrackerWidget(slotPluginOff, { draft: draft });
    t.assert(slotPluginOff._innerHTML.indexOf('data-ht-ready') === -1,
      'Gear Manager off means no readiness row (no pack, no shopping seam)');

    // Ingredients: MealLibrary.shoppingToBuy is the shopping list's projection.
    sb.sandbox.window.MealLibrary = { shoppingToBuy: function () { return { total: 7, toBuy: 2, owned: 5 }; } };
    const slotShop = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotShop, { draft: draft });
    t.assert(slotShop._innerHTML.indexOf('2 ingredients to buy') !== -1,
      'the dashboard states the ingredients still to buy');
    t.assert(slotShop._innerHTML.indexOf('data-ht-ready="buy"') !== -1
      || /data-ht-meals="1"[\s\S]*2 ingredients to buy/.test(slotShop._innerHTML),
      'the buy count is shown as a readiness fact or combined into the meals button');

    sb.sandbox.window.MealLibrary = { shoppingToBuy: function () { return { total: 7, toBuy: 0, owned: 7 }; } };
    const slotDone = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotDone, { draft: draft });
    t.assert(slotDone._innerHTML.indexOf('All ingredients bought') !== -1,
      'a fully-bought list says so instead of "0 ingredients to buy"');

    // No seam → no fact: a shop count the list did not state would be a guess.
    delete sb.sandbox.window.MealLibrary;
    const slotNo = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slotNo, { draft: draft });
    t.assert(slotNo._innerHTML.indexOf('data-ht-ready="buy"') === -1,
      'no shopping seam means no shopping fact');

    // Active Trip already states packed on its pack line — do not double it.
    const at = buildAtSandbox({});
    const slotAt = buildMockSlot();
    at.sandbox.window.mountHydrationTrackerWidget(slotAt, { draft: { activity: 'hike' } });
    t.assert(slotAt._innerHTML.indexOf('data-ht-ready="packed"') === -1,
      'the packed count is stated once on the Active Trip (its pack line)');
  });

  await tester.group('dashboard numbers come from the shared engine (per day)', (t) => {
    // The dashboard used to run a PRIVATE model (2.5/3.5/5.5 L by effort grade,
    // its own kcal table). On one ordinary hiking draft that model and the
    // planner disagreed about the same trip. The card is a dashboard card, so it
    // still speaks per DAY — but the day is now the planner's own trip total
    // divided by the planner's own day count.
    const sb = buildSandbox({});
    sb.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
    loadWidget(sb.sandbox);
    sb.sandbox.window.HydrationScenarioCalculator = {
      tripDraftScenario: sb.sandbox.tripDraftScenario,
      calculate: sb.sandbox.calculateScenario
    };
    const draft = { origin: 'Sierra', activity: 'hike', durationDays: 3, startDate: '2026-08-01', endDate: '2026-08-03' };
    const scen = sb.sandbox.calculateScenario(sb.sandbox.tripDraftScenario(draft));
    t.assert(scen.tripDays === 3, 'precondition: the scenario spans the trip’s three days');
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
    const perDay = num1(cardWaterL(scen) / scen.tripDays);
    t.assert(new RegExp('data-bind="ht-amt">' + perDay + '<').test(slot._innerHTML),
      'the dashboard shows the planner’s per-day water (' + perDay + ' L), not a private model’s');
    t.assert(slot._innerHTML.indexOf('>per day<') !== -1,
      'and labels it per day (a dashboard card, not a trip total)');
    t.assert(slot._innerHTML.indexOf('>total<') === -1,
      'never presents a per-day figure as the trip total');
    const perDayKcal = Math.round(scen.totalCalories / scen.tripDays).toLocaleString();
    t.assert(new RegExp('data-bind="ht-cals">' + perDayKcal + '<').test(slot._innerHTML),
      'the fuel figure is the planner’s per-day calorie target too');
  });

  await tester.group('compact card states how far the meal plan has got', (t) => {
    // The food half of the same trip: the panel's headline (servings + coverage)
    // was invisible on the card, which only ever talked about water and the
    // fuel requirement. The numbers come from MealPlanBrief — the planner over
    // the store's picks — so both surfaces read one progress figure.
    const sb = buildAtSandbox({});
    sb.sandbox.window.MealLibrary = {
      surfaceTripKey() { return 'trip:1'; },
      getSelection() { return { u_1: 2 }; },
      listLibrary() { return [{ id: 'u_1', slot: 'breakfast', kcal: 400, grams: 150 }]; }
    };
    sb.sandbox.window.MealPlanner = {
      deriveMealPlan() {
        return { days: 1, kcalPerDay: 2000, chosen: { count: 3, kcalPerDay: 1000, coverage: 0.5 } };
      }
    };
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: { activity: 'hike', durationDays: 1 } });
    t.assert(slot._innerHTML.indexOf('data-ht-meals="1"') !== -1,
      'the meal progress is a control (its doorway into the planner)');
    t.assert(slot._innerHTML.indexOf('3 servings · 50% of the day') !== -1,
      'it names the planner’s servings and coverage');
    // No shopping seam in this fixture, so the ingredients' bought state is
    // unknown — and an unknown buy state is not green (user report 2026-11-22).
    t.assert(slot._innerHTML.indexOf('class="ht-meals is-shopping"') !== -1,
      'a planned trip with an unknown shopping state is amber, never green');
    t.assert(/aria-label="Open the meal planner — 3 servings picked, 50% of the day covered"/.test(slot._innerHTML),
      'the accessible name states the same two numbers');
    // The collapsed card's own sub line names the FOOD too (user request:
    // "mention also how many meals we are adding"), from the same brief, so the
    // mini and the line above it cannot disagree about the number.
    t.assert(/class="ht-mini-sub">[^<]*· 3 servings/.test(slot._innerHTML),
      'the mini sub line states the servings the trip is adding (got '
        + (slot._innerHTML.match(/<span class="ht-mini-sub">[^]*?<\/span>/) || ['none'])[0] + ')');
    // THE NUTRITION HALF, NOT JUST A SERVING COUNT (user report: "we need the
    // meals/nutrition too"): the planner's own coverage figure rides the mini,
    // so the collapsed card says how much of the day the food covers.
    t.assert(/class="ht-mini-sub">[^<]*· 3 servings · \d+% of the day/.test(slot._innerHTML),
      'and how much of the day those servings cover (got '
        + ((slot._innerHTML.match(/class="ht-mini-sub">([^<]*)</) || [])[1] || 'none') + ')');
    // …AND THE SCOPE WORD IS NOT A TRAILING FRAGMENT (user report: the line ended
    // "… 3 ingredients to buy · total"): it qualifies the kcal it belongs to.
    t.assert(!/class="ht-mini-sub">[^<]*· total</.test(slot._innerHTML),
      'the scope word does not trail the line (got '
        + ((slot._innerHTML.match(/class="ht-mini-sub">([^<]*)</) || [])[1] || 'none') + ')');
    t.assert(/class="ht-mini-sub">[\d,]+ kcal (total|per day)/.test(slot._innerHTML),
      'it sits beside the calorie figure it qualifies');

    // ONE serving is not "1 servings" (user request: "improve this version"):
    // the count and its noun agree in the line, in the spoken label and in the
    // collapsed card's sub line.
    sb.sandbox.window.MealPlanner.deriveMealPlan = () => (
      { days: 1, kcalPerDay: 2000, chosen: { count: 1, kcalPerDay: 500, coverage: 0.05 } }
    );
    const oneSlot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(oneSlot, { draft: { activity: 'hike', durationDays: 1 } });
    t.assert(/class="ht-meals-txt">1 serving · \d+% of the day</.test(oneSlot._innerHTML),
      'a single serving is singular in the line (got '
        + ((oneSlot._innerHTML.match(/class="ht-meals-txt">([^<]*)</) || [])[1] || 'none') + ')');
    t.assert(oneSlot._innerHTML.indexOf('1 servings') === -1,
      'and nowhere on the card does "1 servings" appear');
    t.assert(/aria-label="Open the meal planner — 1 serving picked, \d+% of the day covered"/.test(oneSlot._innerHTML),
      'the accessible name agrees with the visible line');
    t.assert(/class="ht-mini-sub">[^<]*· 1 serving(?!s)/.test(oneSlot._innerHTML),
      'and so does the mini sub line (got '
        + ((oneSlot._innerHTML.match(/class="ht-mini-sub">([^<]*)</) || [])[1] || 'none') + ')');
    sb.sandbox.window.MealPlanner.deriveMealPlan = () => (
      { days: 1, kcalPerDay: 2000, chosen: { count: 3, kcalPerDay: 1000, coverage: 0.5 } }
    );

    // No picks is a different message — not "0% of the day", which reads as a
    // measured shortfall rather than a step the user has not taken yet.
    sb.sandbox.window.MealPlanner.deriveMealPlan = () => (
      { days: 1, kcalPerDay: 2000, chosen: { count: 0, kcalPerDay: 0, coverage: 0 } }
    );
    const emptySlot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(emptySlot, { draft: { activity: 'hike', durationDays: 1 } });
    t.assert(emptySlot._innerHTML.indexOf('No meals picked yet') !== -1, 'no picks is said plainly');
    t.assert(emptySlot._innerHTML.indexOf('class="ht-meals is-empty"') !== -1, 'and styled as pending');
    t.assert(emptySlot._innerHTML.indexOf('0% of the day') === -1,
      'no measured shortfall is claimed before anything is picked');
    const emptyMini = (emptySlot._innerHTML.match(/class="ht-mini-sub">([^<]*)</) || [])[1] || '';
    t.assert(emptyMini.indexOf('serving') === -1,
      'and the mini makes no claim about servings when nothing is picked (got "' + emptyMini + '")');

    // Without the store/planner seams the line is absent, never zeroed.
    const bare = buildSandbox({});
    loadWidget(bare.sandbox);
    const bareSlot = buildMockSlot();
    bare.sandbox.window.mountHydrationTrackerWidget(bareSlot, { draft: { activity: 'hike' } });
    t.assert(bareSlot._innerHTML.indexOf('data-ht-meals') === -1,
      'no meal seams → no claim about meals');
  });

  await tester.group('active trip: the card states whether the plan is in the Gear Pack', (t) => {
    // User request: on the Active Trip the compact card must inform the user
    // whether the recommended hydration & nutrition made it into the Gear Pack
    // — and say nothing when the Gear Manager plugin is off (no pack to be in).
    // The verdict is GearPackCore's, so these assertions read the SAME seams the
    // pack reads: the checklist map (td_gear_checklist) and htfp_pack_mode.
    const plainT = function (k, f) { return f; };

    // ── AUTO with nothing ticked is NOT green (user report 2026-11-22) ──
    // The pill used to go green as soon as the planner had written the rows,
    // which is exactly when they are still unpacked — a green status over an
    // empty bag. Green is the ticks now, so an AUTO pack with no ticks says so.
    const auto = buildAtSandbox({});
    const slotAuto = buildMockSlot();
    auto.sandbox.window.mountHydrationTrackerWidget(slotAuto, { draft: { activity: 'hike' } });
    t.assert(auto.planRows.length >= 2, 'plan derives water + food rows (precondition)');
    t.assert(slotAuto._innerHTML.indexOf('class="ht-pack-status is-added"') === -1,
      'AUTO with nothing packed is not green');
    t.assert(slotAuto._innerHTML.indexOf('class="ht-pack-status is-missing"') !== -1,
      '…it is stated as pending');
    t.assert(/<button type="button" class="ht-pack-status is-missing" data-ht-pack-link="1"/.test(slotAuto._innerHTML),
      'the line is a BUTTON that opens the Gear Pack, styled as the status row');
    t.assert(slotAuto._innerHTML.indexOf('</button><div class="ht-pack-status') === -1,
      'one line only — it replaced the old non-interactive div');
    // The count lives in the SENTENCE, not a second badge (the `data-ht-pack-count`
    // pill the old markup carried is gone: two statements of one number).
    // Nothing on the list yet → the line NAMES that instead of counting zero
    // rows ("0 of 2 packed" over a list nobody has touched reads as a failure).
    t.assert(slotAuto._innerHTML.indexOf('Not in your gear pack yet') !== -1,
      'with nothing on the list the line says so in words');
    t.assert(slotAuto._innerHTML.indexOf('data-ht-pack-count') === -1,
      'and the count is stated once, not beside a second badge');

    // ── every row ticked → green, with the counter at total ──
    const packedMap = {};
    auto.planRows.forEach(function (r) { packedMap[r.name] = true; });
    auto.storage['td_gear_checklist'] = JSON.stringify(packedMap);
    const slotPacked = buildMockSlot();
    auto.sandbox.window.mountHydrationTrackerWidget(slotPacked, { draft: { activity: 'hike' } });
    t.assert(slotPacked._innerHTML.indexOf('class="ht-pack-status is-added"') !== -1,
      'every row packed is green');
    t.assert(slotPacked._innerHTML.indexOf('In your gear pack') !== -1,
      'the green line reads "In your gear pack"');
    t.assert(slotPacked._innerHTML.indexOf(' · ' + auto.planRows.length + ' of ' + auto.planRows.length + ' packed') !== -1,
      'packed rows are counted on the same line');
    // A CHECKLIST KEYED BY THE ROW'S OWN SYNC ID COUNTS (user report 2026-12-03:
    // the card read "0 of 2 packed" beside plan rows the Gear Pack drew ticked).
    // The pack stores a plan row under `hyd:water`; this verdict must read that
    // key, or the sentence and the pack's own ticks disagree.
    const hydMap = {};
    auto.planRows.forEach(function (r) { if (r._hydKey) hydMap['hyd:' + r._hydKey] = true; });
    auto.storage['td_gear_checklist'] = JSON.stringify(hydMap);
    const slotHyd = buildMockSlot();
    auto.sandbox.window.mountHydrationTrackerWidget(slotHyd, { draft: { activity: 'hike' } });
    t.assert(slotHyd._innerHTML.indexOf(auto.planRows.length + ' of ' + auto.planRows.length + ' packed') !== -1,
      'a checklist keyed by the plan rows\u2019 own hyd keys counts as packed (got '
        + ((slotHyd._innerHTML.match(/[0-9]+ of [0-9]+ packed/) || [])[0] || 'none') + ')');
    t.assert(slotHyd._innerHTML.indexOf('class="ht-pack-status is-added"') !== -1,
      'and the line goes green on the pack\u2019s own ticks');

    // ── MANUAL: the user owns the list, so PRESENCE is the answer ──
    const manualSolo = buildAtSandbox({ 'htfp_pack_mode': 'MANUAL' });
    const slotNone = buildMockSlot();
    manualSolo.sandbox.window.mountHydrationTrackerWidget(slotNone, { draft: { activity: 'hike' } });
    t.assert(slotNone._innerHTML.indexOf('class="ht-pack-status is-missing"') !== -1,
      'MANUAL with an empty pack is stated as missing');
    t.assert(slotNone._innerHTML.indexOf('Not in your gear pack yet') !== -1,
      'the missing line names the state');
    t.assert(/add it in the planner/.test(slotNone._innerHTML),
      'the missing line names where to add it (the card tap opens the planner)');

    const manualPart = buildAtSandbox({ 'htfp_pack_mode': 'MANUAL' });
    const partMap = {};
    partMap[manualPart.planRows[0].name] = false; // added by the planner, not packed
    manualPart.storage['td_gear_checklist'] = JSON.stringify(partMap);
    const slotPart = buildMockSlot();
    manualPart.sandbox.window.mountHydrationTrackerWidget(slotPart, { draft: { activity: 'hike' } });
    t.assert(slotPart._innerHTML.indexOf('1 of ' + manualPart.planRows.length + ' in your gear pack') !== -1,
      'a partially added pack is counted (1 of ' + manualPart.planRows.length + ')');

    // Rows ON the list but UNTICKED are the case the user reported: they are
    // "in the pack" by filing and not packed, so the pill must not be green.
    const manualAll = buildAtSandbox({ 'htfp_pack_mode': 'MANUAL' });
    const allMap = {};
    manualAll.planRows.forEach(function (r) { allMap[r.name] = false; });
    manualAll.storage['td_gear_checklist'] = JSON.stringify(allMap);
    const slotAll = buildMockSlot();
    manualAll.sandbox.window.mountHydrationTrackerWidget(slotAll, { draft: { activity: 'hike' } });
    t.assert(slotAll._innerHTML.indexOf('class="ht-pack-status is-added"') === -1,
      'MANUAL + every row added but none packed is NOT green');
    t.assert(slotAll._innerHTML.indexOf('0 of ' + manualAll.planRows.length + ' packed') !== -1,
      '…it states the real ticks (0 of ' + manualAll.planRows.length + ' packed)');
    t.assert(slotAll._innerHTML.indexOf('Not in your gear pack yet') === -1,
      'the missing sentence is gone once every row is there');

    // Tick them and the same list turns green.
    manualAll.planRows.forEach(function (r) { allMap[r.name] = true; });
    manualAll.storage['td_gear_checklist'] = JSON.stringify(allMap);
    const slotAllPacked = buildMockSlot();
    manualAll.sandbox.window.mountHydrationTrackerWidget(slotAllPacked, { draft: { activity: 'hike' } });
    t.assert(slotAllPacked._innerHTML.indexOf('class="ht-pack-status is-added"') !== -1,
      'ticking every plan row turns the pill green');

    // ── plugin off: no pack to be in ──
    const pluginOff = buildAtSandbox({ 'plugin_gearManager': 'false' });
    const slotOff = buildMockSlot();
    pluginOff.sandbox.window.mountHydrationTrackerWidget(slotOff, { draft: { activity: 'hike' } });
    t.assert(slotOff._innerHTML.indexOf('class="ht-pack-status') === -1,
      'Gear Manager plugin off: the line is not rendered at all');

    // ── dashboard: the line belongs to the ACTIVE TRIP ──
    const dash = buildSandbox({});
    dash.sandbox.window.NUTRITION_CONFIG = NUTRITION_CONFIG_STUB;
    loadWidget(dash.sandbox);
    const slotDash = buildMockSlot();
    dash.sandbox.window.mountHydrationTrackerWidget(slotDash, { draft: { activity: 'hike' } });
    t.assert(slotDash._innerHTML.indexOf('class="ht-pack-status') === -1,
      'dashboard mount states nothing about the pack (active trip only)');

    // ── module seam: verdict does not depend on legacy window bridge ──
    const noBridge = buildAtSandbox({});
    delete noBridge.sandbox.window.HydrationScenarioCalculator;
    const slotNoBridge = buildMockSlot();
    noBridge.sandbox.window.mountHydrationTrackerWidget(slotNoBridge, { draft: { activity: 'hike' } });
    t.assert(slotNoBridge._innerHTML.indexOf('class="ht-pack-status') !== -1,
      'plan sync uses module/GearPackCore seams, not the legacy window bridge');

    // ── one verdict, one owner ──
    t.assert((gearPackCoreSrc.match(/function gearPackPlanSyncState/g) || []).length === 1,
      'the pack-sync verdict has exactly one definition (GearPackCore)');
    // The full planner's own pack-sync bar is gone (user request: "remove from
    // the widget"), so this compact card is the ONE surface that paints the
    // verdict — and the full planner must not grow a second reader of it.
    const fullSrc = fs.readFileSync(path.join(WIDGET_DIR, 'HydrationTrackerFullWidget.mjs'), 'utf8');
    t.assert(!/gearPackPlanSyncState\(/.test(fullSrc) && !/data-htfp-pack-mode/.test(fullSrc),
      'the full planner renders no second pack bar (this card owns the verdict line)');
    t.assert(!/\[data-widget-state="mini"\][^\n]*ht-pack-status/.test(mjsSrc),
      'no mini-state rule for the line: the collapsed card keeps its geometry');
    // The four strings ship in both locales (audit-i18n-dict-parse is the
    // parity gate; this pins that the widget's own keys reached the dict at all).
    const dictSrc = fs.readFileSync(path.join(WIDGET_DIR, '..', '..', '..', 'js', 'i18n-dict.mjs'), 'utf8');
    ['packLineAdded', 'packLinePacked', 'packLinePartial', 'packLineMissing'].forEach(function (k) {
      const hits = (dictSrc.match(new RegExp("'widget\\.hydration\\." + k + "'", 'g')) || []).length;
      t.assert(hits === 2, 'widget.hydration.' + k + ' has an EN + ES entry (' + hits + ')');
    });
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountHydrationTrackerWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
