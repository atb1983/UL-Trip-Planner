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

function loadWidget(sandbox) {
  vm.runInContext(stripEsm(effortGradeSrc), sandbox, { filename: 'EffortGrade.mjs' });
  vm.runInContext(stripEsm(mjsSrc), sandbox);
}

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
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
      return null;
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
        addEventListener: function() {},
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
    addEventListener() {},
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
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('HydrationTrackerWidget.mjs: static source check', (t) => {
    // The widget is loaded by the shell as a real module and reads the trip's
    // ONE effort grade from the shared service — the single import it may
    // declare (any second one means a surface grew its own copy again).
    const imports = (mjsSrc.match(/^\s*import\s+[^;]+;/gm) || []);
    t.assert(imports.length === 1 && /from '\/js\/services\/EffortGrade\.mjs'/.test(imports[0]),
      'exactly one import: the shared effort grade (' + imports.join(' | ') + ')');
    t.assert(!/var intensity = draft\.intensity/.test(mjsSrc),
      'no reader falls back to the draft\u2019s raw intensity mirror');
    t.assert((mjsSrc.match(/effortGrade\(draft\)/g) || []).length === 2,
      'both the hydration and the nutrition heuristic grade through the shared resolver');
    t.assert(/window\.mountHydrationTrackerWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountHydrationTrackerWidget\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/Hydration & Nutrition/.test(mjsSrc), 'title remains Hydration & Nutrition');
    t.assert(/function getNutritionData/.test(mjsSrc), 'getNutritionData heuristic present');
    t.assert(/ht-water-orb/.test(mjsSrc), 'compact view has a visual water orb');
    // User request: the orb is interactive on hover — it scales, the water
    // rises + waves faster, the content pops, and a tooltip shows the amount.
    t.assert(/\.ht-water-orb:hover\{[^}]*transform:scale\(1\.06\)/.test(mjsSrc),
      'orb scales up on hover');
    t.assert(mjsSrc.indexOf('.ht-water-orb:hover .ht-water-fill{height:calc(var(--ht-water-pct) + 10%)') !== -1,
      'water rises visibly on hover');
    t.assert(/title=\"\' \+ _esc\(hData\.water \+ 'L '/.test(mjsSrc),
      'orb carries a tooltip with the water amount');
    t.assert(/ht-fuel-fill/.test(mjsSrc), 'compact view has a visual fuel bar');
    t.assert(/function _esc/.test(mjsSrc), 'defines its own module-scope _esc escape helper');
    const escDefIdx = mjsSrc.indexOf('function _esc');
    const escUseIdx = mjsSrc.indexOf('_esc(hData.label)');
    t.assert(escDefIdx !== -1 && escUseIdx !== -1 && escDefIdx < escUseIdx, '_esc is defined before its first call site');
    // User report: the demo badge rendered inside a BLUE capsule. The badge
    // was passed as BaseWidget.header's positional `meta` arg, which wraps it
    // in <span class="w-meta"> — and the global .w-meta rule paints that
    // wrapper cyan. Regression: it must go through opts.metaHtml so the gold
    // .plugin-demo-badge renders raw, unwrapped.
    t.assert(/BaseWidget\.header\('💧', 'Hydration & Nutrition', null, \{/.test(mjsSrc),
      'header passes null positional meta (no w-meta wrapper)');
    t.assert(/metaHtml: metaHtml/.test(mjsSrc),
      'demo badge is delivered via opts.metaHtml (renders raw, no blue pill)');
    t.assert(!/header\('💧', 'Hydration & Nutrition', metaHtml,/.test(mjsSrc),
      'badge is no longer passed as the wrapped positional meta arg');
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
    t.assert(slot._innerHTML.indexOf('ht-water-fill') !== -1, 'renders animated water fill');
    t.assert(slot._innerHTML.indexOf('ht-fuel-fill') !== -1, 'renders animated fuel fill');
    t.assert(slot._innerHTML.indexOf('role="img"') !== -1, 'visual summary has an accessible name');
    // Collapse contract: the mini preview must be a DIRECT child of the
    // .widget wrapper (registry hides every other direct child in mini
    // mode) — wrapping it in .ht-root made the collapsed card blank.
    t.assert(slot._innerHTML.indexOf('widget-mini-preview') !== -1
      && slot._innerHTML.indexOf('widget-mini-preview') < slot._innerHTML.indexOf('class="ht-root"'),
      'collapsed preview is a direct child of .widget (blank-mini regression)');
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
    t.assert(/5\.1 L · 0\.42 L\/h/.test(mini), 'mini headline shows water total + per-hour pace (5.1 L · 0.42 L/h)');
    t.assert(/3,600 kcal/.test(mini), 'mini sub line shows the calorie total (3,600 kcal)');
    t.assert(/High exertion/.test(mini), 'mini sub line keeps the intensity/context label');
    t.assert(/est\. nutrition/.test(mini), 'heuristic mini still flags est. nutrition');
    // User request ("mini mode needs improvements"): the widget's promise is
    // water + electrolytes + calories — the tabs were computed but never
    // rendered. The collapsed card now carries them too.
    t.assert(/🧂 10 tabs/.test(mini), 'mini sub line shows the electrolyte tab count (🧂 10 tabs)');
  });

  await tester.group('collapsed mini preview dedupes the pace in scenario mode', (t) => {
    // Scenario mode: the activity label embeds the pace ("· 0.20 L/h") and the
    // headline also shows it — the mini must not repeat it in the sub line.
    const sb = buildSandbox({ storage: { 'td_shell_mode': 'deployed' } });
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
    // The scenario label embeds the pace; after dedupe only the headline
    // should carry "L/h" (the sub label drops its trailing pace segment).
    const paceMatches = mini.match(/[0-9]\.[0-9]{2} L\/h/g) || [];
    t.assert(paceMatches.length === 1, 'pace appears exactly once in the mini (headline only)');
    t.assert(/total/.test(mini), 'scenario mini flags the trip total');
  });

  await tester.group('dashboard saved scenario drives the compact card + mini and swaps the badge', (t) => {
    // User request: the dashboard mock scenario's settings persist and the
    // normal widget (and mini) reflect the SAME scenario; the weather demo
    // badge is replaced by a "Your scenario" pill on the dashboard.
    const sb = buildSandbox({});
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
    try { vm.runInContext(stripEsm(hydrationScenarioSrc), sb.sandbox); } catch (e) { /* best-effort */ }
    // Production bridge (full planner) shape — including the NEW
    // readSavedScenario + normalizeScenario members the compact widget reads.
    sb.sandbox.window.HydrationScenarioCalculator = {
      calculate: sb.sandbox.calculateScenario,
      normalizeScenario: sb.sandbox.normalizeScenario,
      tripDraftScenario: sb.sandbox.tripDraftScenario,
      readSavedScenario: function () {
        return { duration: 2, activity: 'walk', intensity: 'easy', temperature: 'cool', userWeight: 55 };
      }
    };
    loadWidget(sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {});
    // Walk 2h easy cool 55kg → small totals; the card + mini must show the
    // scenario numbers, not the dashboard daily heuristic (3.0–3.5 L/day).
    const expected = sb.sandbox.calculateScenario(sb.sandbox.normalizeScenario({ duration: 2, activity: 'walk', intensity: 'easy', temperature: 'cool', userWeight: 55 }));
    t.assert(new RegExp('data-bind="ht-amt">' + expected.totalWater.toFixed(1) + '<').test(slot._innerHTML),
      'compact card shows the saved dashboard scenario total (' + expected.totalWater.toFixed(1) + ' L)');
    t.assert(slot._innerHTML.indexOf('>total<') !== -1 && slot._innerHTML.indexOf('>per day<') === -1,
      'compact card labels the scenario amount as total (not per day)');
    const mini = slot._innerHTML.slice(slot._innerHTML.indexOf('widget-mini-preview'), slot._innerHTML.indexOf('class="ht-root"'));
    t.assert(mini.indexOf(expected.totalWater.toFixed(1) + ' L') !== -1,
      'mini headline reflects the saved scenario total');
    t.assert(mini.indexOf('total') !== -1, 'mini flags the scenario as a total');
    // Badge swap: dashboard + saved scenario → "Your scenario" pill, never
    // the weather demo badge.
    t.assert(slot._innerHTML.indexOf('ht-scenario-badge') !== -1 &&
      slot._innerHTML.indexOf('Your scenario') !== -1,
      'dashboard: "Your scenario" badge replaces the demo pill');
    t.assert(slot._innerHTML.indexOf('data-gp-action="demo-api-keys"') === -1,
      'dashboard: no weather demo-data badge element when a saved scenario exists (CSS rules may still reference the class)');
  });

  await tester.group('live sync: td:hydration-changed re-mounts the card with the new scenario', (t) => {
    // User request: "sync both in real time, not just when we refresh the
    // app". The full planner emits td:hydration-changed on every recompute;
    // the compact card must follow WITHOUT a remount/refresh, by re-reading
    // the persisted dashboard scenario through the shared bridge.
    const sb = buildSandbox({});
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
    try { vm.runInContext(stripEsm(hydrationScenarioSrc), sb.sandbox); } catch (e) { /* best-effort */ }
    // Bridge simulates the planner's persisted scenario — a mutable snapshot
    // the widget re-reads on each mount (scenario A → update → B).
    var saved = { duration: 2, activity: 'walk', intensity: 'easy', temperature: 'cool', userWeight: 55 };
    sb.sandbox.window.HydrationScenarioCalculator = {
      calculate: sb.sandbox.calculateScenario,
      normalizeScenario: sb.sandbox.normalizeScenario,
      tripDraftScenario: sb.sandbox.tripDraftScenario,
      readSavedScenario: function () { return saved; }
    };
    loadWidget(sb.sandbox);

    const slot = buildMockSlot();
    sb.sandbox.window.mountHydrationTrackerWidget(slot, {});
    const calcA = sb.sandbox.calculateScenario(sb.sandbox.normalizeScenario({
      duration: 2, activity: 'walk', intensity: 'easy', temperature: 'cool', userWeight: 55
    }));
    t.assert(new RegExp('data-bind="ht-amt">' + calcA.totalWater.toFixed(1) + '<').test(slot._innerHTML),
      'precondition: card shows scenario A total (' + calcA.totalWater.toFixed(1) + ' L)');

    // Planner recomputes + persists scenario B, then announces it.
    saved = { duration: 8, activity: 'hike', intensity: 'high', temperature: 'hot', userWeight: 85 };
    const calcB = sb.sandbox.calculateScenario(sb.sandbox.normalizeScenario(saved));
    sb.emitDoc('td:hydration-changed');

    t.assert(new RegExp('data-bind="ht-amt">' + calcB.totalWater.toFixed(1) + '<').test(slot._innerHTML),
      'card follows the announced scenario live (' + calcB.totalWater.toFixed(1) + ' L, no refresh)');
    t.assert(!new RegExp('data-bind="ht-amt">' + calcA.totalWater.toFixed(1) + '<').test(slot._innerHTML),
      'the previous scenario total is gone from the card');
    const miniB = slot._innerHTML.slice(slot._innerHTML.indexOf('widget-mini-preview'), slot._innerHTML.indexOf('class="ht-root"'));
    t.assert(miniB.indexOf(calcB.totalWater.toFixed(1) + ' L') !== -1,
      'mini preview follows the announced scenario live too');
    t.assert(slot._innerHTML.indexOf('ht-scenario-badge') !== -1,
      'dashboard badge still shows "Your scenario" after the live sync');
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

  await tester.group('fuel visual scales with nutrition intensity', (t) => {
    const renderFuelPct = (draft) => {
      const sb = buildSandbox({});
      loadWidget(sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountHydrationTrackerWidget(slot, { draft: draft });
      const match = /style="--ht-fuel-pct:(\d+)%"/.exec(slot._innerHTML);
      return match ? Number(match[1]) : 0;
    };
    const low = renderFuelPct({ intensity: 'low' });
    const mod = renderFuelPct({ intensity: 'mod' });
    const high = renderFuelPct({ intensity: 'high' });
    t.assert(low > 0 && low < mod, `low fuel load (${low}%) < mod (${mod}%)`);
    t.assert(mod < high, `mod fuel load (${mod}%) < high (${high}%)`);
  });

  await tester.group('reduced-motion CSS disables decorative animation', (t) => {
    t.assert(/prefers-reduced-motion:reduce/.test(mjsSrc), 'reduced-motion media query exists');
    t.assert(/\.ht-water-fill,\.ht-water-fill::before,\.ht-fuel-fill\{animation:none!important\}/.test(mjsSrc),
      'reduced-motion disables water and fuel animations');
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

    // Heuristic mode (dashboard, no live trip) still shows the daily
    // estimate, now explicitly labeled per day.
    const sbDash = buildSandbox({});
    loadWidget(sbDash.sandbox);
    const slotDash = buildMockSlot();
    sbDash.sandbox.window.mountHydrationTrackerWidget(slotDash);
    t.assert(slotDash._innerHTML.indexOf('>per day<') !== -1,
      'dashboard (no trip) labels the heuristic amount per day');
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
