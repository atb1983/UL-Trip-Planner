/**
 * WaterRadarWidget.tests.js — On-Trail Water Radar widget tests.
 * =============================================================
 *
 * Tests:
 *   1. Module structure & exports
 *   2. BaseWidget chrome compliance (header + container + labelledBy)
 *   3. Mount rendering (Hero carry recommendation, water sources, mini preview)
 *   4. Verified vs seasonal status cards
 *   5. Unmount & cleanup
 *
 * Run: node src/views/widgets/WaterRadarWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'WaterRadarWidget.mjs'), 'utf8');

function _mockInput(initialValue) {
  const el = createMockElement('input');
  el.value = initialValue !== undefined ? initialValue : '';
  el.focus = function () {};
  return el;
}

function createMockElement(tag) {
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  const children = [];

  return {
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    className: '',
    _innerHTML: '',
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c); else classes.add(c);
        } else if (force) classes.add(c); else classes.delete(c);
      }
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    get textContent() { return this._textContent !== undefined ? this._textContent : this._innerHTML.replace(/<[^>]+>/g, ''); },
    set textContent(v) { this._textContent = String(v); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    trigger(type, ev) {
      if (listeners[type]) listeners[type].forEach(fn => fn(ev || {}));
    },
    appendChild(child) { children.push(child); return child; },
    querySelector(selector) {
      if (selector === '#wr-report-flow-btn') return this._reportBtn || (this._reportBtn = createMockElement('button'));
      if (selector === '.wr-body') return this._body || (this._body = createMockElement('div'));
      if (selector === '[data-wr-cat="shelter"]') return this._allTabs ? this._allTabs[1] : null;
      if (selector === '[data-wr-cat="campsite"]') return this._allTabs ? this._allTabs[2] : null;
      if (selector === '[data-wr-cat="resupply"]') return this._allTabs ? this._allTabs[3] : null;
      if (selector === '#wr-add-name') return this._addName || (this._addName = _mockInput(''));
      if (selector === '#wr-add-note') return this._addNote || (this._addNote = _mockInput(''));
      if (selector === '#wr-add-source-toggle') return this._addToggle || (this._addToggle = createMockElement('button'));
      if (selector === '#wr-add-source-form') return this._addForm || (this._addForm = createMockElement('div'));
      if (selector === '#wr-add-source-save') return this._addSave || (this._addSave = createMockElement('button'));
      if (selector === '#wr-add-source-cancel') return this._addCancel || (this._addCancel = createMockElement('button'));
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-wr-cat]' && this._allTabs) return this._allTabs;
      if (this._allTabs === undefined && selector === '[data-wr-cat]') {
        this._allTabs = ['water', 'shelter', 'campsite', 'resupply'].map(function (id) {
          const b = createMockElement('button');
          b.setAttribute('data-wr-cat', id);
          return b;
        });
        return this._allTabs;
      }
      if (selector === '[data-wr-intake-add]') {
        if (!this._intakeBtns) {
          this._intakeBtns = ['0.25', '0.5', '1'].map(function (v) {
            const b = createMockElement('button');
            b.setAttribute('data-wr-intake-add', v);
            b.setAttribute('data-wr-intake-cat', 'water');
            return b;
          });
        }
        return this._intakeBtns;
      }
      if (selector === '[data-wr-intake-clear]') {
        if (!this._clearBtn) {
          const b = createMockElement('button');
          b.setAttribute('data-wr-intake-clear', 'water');
          this._clearBtn = b;
        }
        return [this._clearBtn];
      }
      return [];
    }
  };
}

function runSandbox(customGlobals = {}) {
  const registered = {};
  const store = {};
  const mockLocalStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; }
  };
  const mockBaseWidget = {
    header: (emoji, title, meta, opts) => {
      opts = opts || {};
      return `<div class="w-h"><span class="w-emoji">${emoji}</span><span class="w-title" id="${opts.titleId || ''}">${title}</span>${meta || ''}</div>`;
    },
    container: (body, extraClass, opts) => {
      opts = opts || {};
      return `<div class="widget ${extraClass || ''}" role="region" aria-labelledby="${opts.labelledBy || ''}">${body}</div>`;
    }
  };

  const sandbox = {
    console: console,
    window: {
      BaseWidget: mockBaseWidget,
      WidgetRegistry: {
        register: (name, desc) => { registered[name] = desc; }
      },
      localStorage: mockLocalStorage,
      ...customGlobals
    },
    document: {
      createElement: (tag) => createMockElement(tag)
    }
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripEsm(mjsSrc), ctx);
  return { sandbox: sandbox.window, registered };
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Module Structure & Registration', (t) => {
    const { sandbox, registered } = runSandbox();
    t.assert(typeof sandbox.mountWaterRadarWidget === 'function', 'mountWaterRadarWidget exported on window');
    t.assert(typeof sandbox.unmountWaterRadarWidget === 'function', 'unmountWaterRadarWidget exported on window');
    t.assert(typeof sandbox.refreshWaterRadarWidget === 'function', 'refreshWaterRadarWidget exported on window');
    t.assert(registered.WaterRadar != null, 'Registered in WidgetRegistry as WaterRadar');
    t.assert(typeof registered.WaterRadar.mount === 'function', 'WidgetRegistry entry has mount');
  });

  await tester.group('2. BaseWidget Compliance & Mounting', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);

    t.assert(slot.innerHTML.includes('water-radar-widget'), 'Rendered with water-radar-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="water-radar-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('Trail POI Radar'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('wr-mini-preview'), 'Included collapsed mini-preview state');
    // No dummy data (user request): without route waypoints the widget
    // renders an honest empty state — never the old sample sources.
    t.assert(!slot.innerHTML.includes('Emerald Creek Spring'), 'No fabricated water sources without route data');
    t.assert(slot.innerHTML.includes('No water-supply waypoints on this route yet'),
      'Honest empty state when no water waypoints exist');
  });

  await tester.group('3. Manual water-source entry (user request)', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);

    const nameInput = slot.querySelector('#wr-add-name');
    const saveBtn = slot.querySelector('#wr-add-source-save');
    t.assert(nameInput != null && saveBtn != null, 'Manual add-source form controls render on the water tab');
    nameInput.value = 'Cedar Spring';
    slot.querySelector('#wr-add-note').value = 'Fast flow after rain';
    saveBtn.trigger('click');
    const body = slot.querySelector('.wr-body');
    // Match the rendered card (>Cedar Spring<) — the input placeholder also
    // mentions "Cedar Spring", so a bare includes() would false-positive.
    t.assert(/\>Cedar Spring</.test(body.innerHTML), 'Saved manual source appears in the water list');
    t.assert(body.innerHTML.includes('MANUAL'), 'Manual entry carries the MANUAL badge');

    // Persistence: a fresh mount reads the saved source back from localStorage.
    const slot2 = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot2);
    t.assert(/\>Cedar Spring</.test(slot2.innerHTML), 'Manual source persists across mounts (localStorage)');

    // Blank names are rejected — no duplicate/blank entry added (same
    // sandbox, so the persisted 'Cedar Spring' is still the only one).
    const slot3 = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot3);
    slot3.querySelector('#wr-add-name').value = '   ';
    slot3.querySelector('#wr-add-source-save').trigger('click');
    // The blank name is rejected, so the (freshly mounted) markup still
    // contains the persisted source exactly once as a LIST CARD (the hero
    // banner also names the next source, so match the card element only).
    // Count the LIST CARD only (icon span + name) — the hero banner and the
    // input placeholder also mention the name, so a bare includes() would
    // false-positive.
    const _cardCnt3 = (slot3.innerHTML.match(/💧<\/span> Cedar Spring<\/div>/g) || []).length;
    t.assert(_cardCnt3 === 1,
      'Blank name is rejected (no duplicate entry)');
  });

  await tester.group('4. PR-TF.4 resource category tabs', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);

    t.assert(slot.innerHTML.includes('wr-tab'), 'Renders category tab bar');
    // Legacy-leak neutralization (AGENTS.md §5.2): the unscoped global
    // `input, select, button { margin-top:25px; width:100% }` rule in
    // Styles.html pushes tabs down / stretches them — the tab CSS must
    // self-neutralize with margin/width/height resets.
    t.assert(/\.wr-tab\{margin:0;width:auto;height:auto;padding:5px 9px/.test(mjsSrc),
      '.wr-tab neutralizes the legacy button margin/width leak (no downward push, no full-width stretch)');
    t.assert(slot.innerHTML.includes('data-wr-cat="water"'), 'Water tab present');
    t.assert(slot.innerHTML.includes('data-wr-cat="shelter"'), 'Shelter tab present');
    t.assert(slot.innerHTML.includes('data-wr-cat="campsite"'), 'Campsite tab present');
    t.assert(slot.innerHTML.includes('data-wr-cat="resupply"'), 'Resupply tab present');
    // Water is the default active category; with no typed waypoints it
    // shows the honest empty state.
    t.assert(slot.innerHTML.includes('No water-supply waypoints on this route yet'),
      'Water tab shows the honest empty state on default');

    // Clicking the Shelter tab swaps the rendered list (the handler
    // re-renders the .wr-body element in place) to its own empty state.
    const shelterTab = slot.querySelector('[data-wr-cat="shelter"]');
    t.assert(shelterTab != null, 'Found shelter tab');
    shelterTab.trigger('click');
    const body = slot.querySelector('.wr-body');
    t.assert(body.innerHTML.includes('No shelter waypoints on this route yet'),
      'Shelter tab shows its own empty state after switching');
    t.assert(/data-wr-cat="shelter"/.test(body.innerHTML) || body.innerHTML.includes('wr-tab'),
      'Re-rendered body carries the tab bar' );
  });

  await tester.group('5. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountWaterRadarWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  // ── Route-derived entries (user request) ───────────────────────────
  await tester.group('6. Entries come from the route waypoints by point type', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot, {
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.02, lon: -3.02, name: 'Cedar Spring', type: 'waypt', pointType: 'water' },
        { lat: 40.03, lon: -3.03, name: 'Ridge Hut', type: 'waypt', pointType: 'shelter' },
        { lat: 40.04, lon: -3.04, name: 'Camp', type: 'dest', pointType: 'camp' }
      ]
    });
    t.assert(slot.innerHTML.includes('Cedar Spring'), 'Water-tagged waypoint renders as a water source');
    t.assert(/\+[\d.]+ km/.test(slot.innerHTML), 'Water entry shows km-along-route distance');
    t.assert(!slot.innerHTML.includes('>Camp<'), 'Non-water waypoints are NOT listed on the water tab');
    t.assert(!slot.innerHTML.includes('>Ridge Hut<'), 'Shelter waypoint is NOT listed on the water tab');

    // The Shelter tab lists the shelter-tagged waypoint instead.
    const shelterTab = slot.querySelector('[data-wr-cat="shelter"]');
    shelterTab.trigger('click');
    const body = slot.querySelector('.wr-body');
    t.assert(body.innerHTML.includes('Ridge Hut'), 'Shelter-tagged waypoint appears on the shelter tab');
    t.assert(!body.innerHTML.includes('Cedar Spring'), 'Water waypoint is NOT listed on the shelter tab');

    // The Campsite tab lists the camp-tagged waypoint.
    const campTab = slot.querySelector('[data-wr-cat="campsite"]');
    campTab.trigger('click');
    const bodyCamp = slot.querySelector('.wr-body');
    t.assert(bodyCamp.innerHTML.includes('Camp'), 'Camp-tagged waypoint appears on the campsite tab');
  });

  // ── Legacy poi injection + honest no-data fallback ─────────────────
  await tester.group('7. Legacy poi injection + honest fallback', (t) => {
    const pois = {
      water: [
        { id: 'x1', name: 'Route Spring', type: 'Spring', status: 'verified', flow: 'High', km: 99 }
      ]
    };
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot, { poi: pois });
    t.assert(slot.innerHTML.includes('Route Spring'), 'Injected water POI renders');
    t.assert(slot.innerHTML.includes('+99 km'), 'Supplied km kept (never fabricated)');

    // No route waypoints anywhere → honest empty state, no dummy sources.
    const { sandbox: sb2 } = runSandbox();
    const slot2 = createMockElement('div');
    sb2.mountWaterRadarWidget(slot2);
    t.assert(!slot2.innerHTML.includes('Emerald Creek Spring')
      && slot2.innerHTML.includes('No water-supply waypoints'),
      'No route/poi → honest empty state, no dummy sources');
  });

  // ── Segment-aware carry estimate (user request) ───────────────────
  await tester.group('8. Segment-aware carry from hydration scenario pace', (t) => {
    const hscStub = {
      tripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ perPersonWaterRate: 0.5, scenario: { duration: 10 } })
    };
    // Live trip (mission_deployed_at set — the radar's trip clock): the
    // carry chip reads "between fills". See group 10 for the pre-launch
    // "from trailhead" copy on the same leg math.
    const liveAgo = Date.now() - (20 * 60 * 1000);
    const { sandbox } = runSandbox({ HydrationScenarioCalculator: hscStub, mission_deployed_at: liveAgo });
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot, {
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.1, lon: -3.1, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
      ]
    });
    // 0.5 L/h × (≈13.3 km / 3.2 km/h ≈ 4.2 h) + 0.2 buffer ≈ 2.3 L
    t.assert(slot.innerHTML.includes('wr-carry'), 'Carry line renders with a measurable next-source leg');
    t.assert(/Carry between fills:/.test(slot.innerHTML), 'Carry line carries the i18n label');
    t.assert(/wr-carry-val">[\d.]+ L<\/span>/.test(slot.innerHTML), 'Carry line shows a numeric litres value');

    // No hydration calculator → no carry line (never fabricates).
    const { sandbox: sb2 } = runSandbox();
    const slot2 = createMockElement('div');
    sb2.mountWaterRadarWidget(slot2, {
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.1, lon: -3.1, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
      ]
    });
    // Note: the injected <style> always contains the `.wr-carry` CSS —
    // assert on the RENDERED element (class="wr-carry" node), not the CSS.
    t.assert(!/class="wr-carry"/.test(slot2.innerHTML),
      'No carry line when no hydration scenario pace exists');
  });

  // ── Nutrition carry on the resupply tab (user request) ─────────────
  await tester.group('9. Food carry between resupplies + intake log + approach alert', (t) => {
    // Food pace from the shared scenario: foodKg 0.8 over a 10h day →
    // 0.1 kg/h; a ~6.4 km leg (2h at 3.2 km/h) → 0.2 kg carry.
    const hscWithFood = {
      tripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ perPersonWaterRate: 0.5, foodKg: 0.8, totalWater: 4, scenario: { duration: 10 } })
    };
    const liveAgo2 = Date.now() - (20 * 60 * 1000);
    const { sandbox } = runSandbox({ HydrationScenarioCalculator: hscWithFood, mission_deployed_at: liveAgo2 });
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot, { category: 'resupply', waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.058, lon: -3.058, name: 'Mountain Store', type: 'waypt', pointType: 'food' }
    ] });
    t.assert(slot.innerHTML.indexOf('Carry between resupplies:') !== -1,
      'resupply tab shows a food carry recommendation (kg)');
    t.assert(/Carry between resupplies: <span class="wr-carry-val">([\d.]+) kg<\/span>/.test(slot.innerHTML),
      'food carry value is in kg');
    const firstCarry = slot.innerHTML.match(/wr-carry-val">([\d.]+) kg</);
    t.assert(firstCarry && Number(firstCarry[1]) > 0.15 && Number(firstCarry[1]) < 0.3,
      'food carry is a plausible ration (≈0.2 kg for the ≈6.4 km leg)');

    // Intake log on the water tab: today's log + quick-add persists. The
    // log is an ON-TRAIL tracker — run this scenario on a LIVE trip (the
    // pre-launch prep card hides it; group 10 pins that contrast).
    const liveAgo3 = Date.now() - (20 * 60 * 1000);
    const { sandbox: sw } = runSandbox({ HydrationScenarioCalculator: hscWithFood, mission_deployed_at: liveAgo3 });
    const slotW = createMockElement('div');
    sw.mountWaterRadarWidget(slotW, {});
    t.assert(slotW.innerHTML.indexOf('Water logged today') !== -1 &&
      slotW.innerHTML.indexOf('0.0 L') !== -1,
      'water tab renders the intake log starting at 0.0 L');
    t.assert(slotW.innerHTML.indexOf('data-wr-intake-add="0.5"') !== -1,
      'water intake has a +0.5 L quick-add button');
    const addBtn = slotW.querySelectorAll('[data-wr-intake-add]').find(function (b) { return b.getAttribute('data-wr-intake-add') === '0.5'; });
    t.assert(!!addBtn, 'found the +0.5 L button');
    addBtn.trigger('click');
    const stored = sw.localStorage.getItem('td_water_intake_log');
    t.assert(stored && JSON.parse(stored) && Object.keys(JSON.parse(stored)).length === 1,
      'quick-add writes today\'s water entry into the intake log');

    // Clear resets today's log.
    const clearBtn = slotW.querySelectorAll('[data-wr-intake-clear]')[0];
    clearBtn.trigger('click');
    const afterClear = sw.localStorage.getItem('td_water_intake_log');
    t.assert(afterClear === null || JSON.stringify(afterClear).indexOf('waterL') === -1,
      'clear removes today\'s logged intake');

    // Approach alert (user request): live trip clock + next source within
    // ~1.2 km → amber "Refill ahead" line; no live trip → no alert.
    // ≈1.25 h elapsed → ≈4.0 km traveled; a source ~5.04 km ahead sits
    // ~1.04 km in front of the estimate → inside the 1.2 km alert window.
    const deployedAgo = Date.now() - (1.25 * 3600 * 1000);
    const approachWp = [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
    ];
    const { sandbox: sa } = runSandbox({
      HydrationScenarioCalculator: hscWithFood,
      mission_deployed_at: deployedAgo
    });
    const slotA = createMockElement('div');
    sa.mountWaterRadarWidget(slotA, { waypoints: approachWp });
    // NB: the injected <style> always contains the `.wr-alert` CSS rule —
    // assert on the RENDERED node (class="wr-alert"), not a bare substring.
    t.assert(slotA.innerHTML.indexOf('class="wr-alert"') !== -1 &&
      slotA.innerHTML.indexOf('Refill ahead:') !== -1,
      'live trip + next source just ahead → approach alert renders');
    t.assert(/Refill ahead: Cedar Spring ~[\d.]+ km/.test(slotA.innerHTML),
      'approach alert names the upcoming source + remaining km');

    const { sandbox: sn } = runSandbox({ HydrationScenarioCalculator: hscWithFood });
    const slotN = createMockElement('div');
    sn.mountWaterRadarWidget(slotN, { waypoints: approachWp });
    t.assert(slotN.innerHTML.indexOf('class="wr-alert"') === -1,
      'no live trip clock → no approach alert (honest, no fabricated position)');
  });

  // ── Pre-launch prep summary (user request) ────────────────────────
  // The radar mounts on the Active Trip canvas BEFORE the trail launch too:
  // without mission_deployed_at (the SAME flag the trip timer + approach
  // alert read) the card renders a preparation briefing — FIRST reliable
  // fill from the trailhead, carry from the trailhead, and no intake log
  // (nothing is consumed on-trail yet). Once the trip is live the same data
  // renders as NEXT-source tracking with the intake log restored.
  await tester.group('10. Pre-launch prep summary vs live tracking', (t) => {
    const hscStub = {
      tripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ perPersonWaterRate: 0.5, scenario: { duration: 10 } })
    };
    const wp = [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
    ];

    // PRE-TRIP (no deployment flag) → prep summary copy, no on-trail log.
    const { sandbox } = runSandbox({ HydrationScenarioCalculator: hscStub });
    const slot = createMockElement('div');
    sandbox.mountWaterRadarWidget(slot, { waypoints: wp });
    t.assert(slot.innerHTML.includes('FIRST:'), 'header meta reads FIRST: before the launch');
    t.assert(slot.innerHTML.includes('First:'), 'mini preview names the FIRST fill before the launch');
    t.assert(slot.innerHTML.includes('First Reliable Fill'), 'hero headline reads First Reliable Fill before the launch');
    t.assert(/Not started . first reliable fill: Cedar Spring/.test(slot.innerHTML),
      'hero sub explains the not-started state with the real source name');
    t.assert(/~[\d.]+ km from the trailhead/.test(slot.innerHTML),
      'prep distances are measured from the trailhead');
    t.assert(/Carry from trailhead:/.test(slot.innerHTML),
      'carry line reads from the trailhead (the first leg IS the start)');
    t.assert(slot.innerHTML.includes('PRE-TRIP'), 'card badge marks the PRE-TRIP state');
    t.assert(!slot.innerHTML.includes('Water logged today') && !slot.innerHTML.includes('data-wr-intake-add'),
      'no intake log before the trip starts (nothing logged on-trail yet)');
    t.assert(!slot.innerHTML.includes('class="wr-alert"'), 'no approach alert before the launch');

    // LIVE (deployment flag set ~20 min ago) → NEXT-source tracking.
    const liveAgo4 = Date.now() - (20 * 60 * 1000);
    const { sandbox: sl } = runSandbox({ HydrationScenarioCalculator: hscStub, mission_deployed_at: liveAgo4 });
    const slotL = createMockElement('div');
    sl.mountWaterRadarWidget(slotL, { waypoints: wp });
    t.assert(slotL.innerHTML.includes('NEXT: '), 'header meta reads NEXT once live');
    t.assert(slotL.innerHTML.includes('Next:'), 'mini preview names the NEXT source once live');
    t.assert(slotL.innerHTML.includes('Next Reliable Fill'), 'hero headline reads Next Reliable Fill once live');
    t.assert(!/first reliable fill/.test(slotL.innerHTML),
      'no pre-launch copy leaks into the live card');
    t.assert(/Carry between fills:/.test(slotL.innerHTML), 'carry line reads between fills once live');
    t.assert(slotL.innerHTML.includes('Water logged today') && slotL.innerHTML.includes('data-wr-intake-add="0.5"'),
      'intake log + quick-add return once the trip is live');
    t.assert(slotL.innerHTML.includes('ROUTE DATA'), 'card badge reads ROUTE DATA once live');

    // State-aware i18n keys: the static dict can't flip copy, so the widget
    // resolves a DIFFERENT key pre-launch (carryStartLabel) than live
    // (carryLabel) — with a globalT stub, the pre-trip card must never show
    // the "between fills" translation.
    const gt = (k) => ({ 'widget.waterRadar.carryLabel': 'CARRY-BETWEEN', 'widget.waterRadar.carryStartLabel': 'CARRY-START' }[k] || k);
    const { sandbox: si } = runSandbox({ HydrationScenarioCalculator: hscStub, globalT: gt });
    const slotI = createMockElement('div');
    si.mountWaterRadarWidget(slotI, { waypoints: wp });
    t.assert(slotI.innerHTML.includes('CARRY-START') && !slotI.innerHTML.includes('CARRY-BETWEEN'),
      'pre-launch carry resolves the carryStartLabel i18n key (never the between-fills copy)');
    const { sandbox: siL } = runSandbox({ HydrationScenarioCalculator: hscStub, globalT: gt, mission_deployed_at: liveAgo4 });
    const slotIL = createMockElement('div');
    siL.mountWaterRadarWidget(slotIL, { waypoints: wp });
    t.assert(slotIL.innerHTML.includes('CARRY-BETWEEN') && !slotIL.innerHTML.includes('CARRY-START'),
      'live carry still resolves the carryLabel i18n key');
  });

  // ── Trip scoping (user report: "Trail POI widget refill should be reset if
  // the user creates a new trip") ──────────────────────────────────────
  // Both of the radar's OWN state stores outlived the trip: the intake log is
  // keyed by day and the manual sources by category, so a brand-new trip
  // opened with the previous trip's refills and hand-added sources on screen.
  // Entries now carry the trip they were captured on and only the current
  // trip's are read back — a reset in effect, without deleting anything.
  await tester.group('11. A new trip starts the radar clean (intake + manual sources)', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ perPersonWaterRate: 0.5, foodKg: 0.8, totalWater: 4, scenario: { duration: 10 } })
    };
    const TRIP_A = {
      origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-20T08:00', durationDays: 2,
      route: { waypoints: [{ lat: 40, lon: -3, name: 'Trailhead' }, { lat: 41, lon: -4, name: 'Camp' }] }
    };
    const TRIP_B = {
      origin: 'Zermatt', destination: 'Matterhorn', startDate: '2026-10-05T07:00', durationDays: 3,
      route: { waypoints: [{ lat: 45, lon: 7, name: 'Zermatt' }, { lat: 46, lon: 8, name: 'Hut' }] }
    };
    const { sandbox } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (20 * 60 * 1000)
    });
    const raw = (key) => { const v = sandbox.localStorage.getItem(key); return v ? JSON.parse(v) : null; };
    const intakeEntry = () => {
      const map = raw('td_water_intake_log') || {};
      const keys = Object.keys(map);
      return keys.length ? map[keys[0]] : null;
    };

    // ── Trip A: log 1 L and add a source by hand.
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_A));
    const slotA = createMockElement('div');
    sandbox.mountWaterRadarWidget(slotA);
    slotA.querySelectorAll('[data-wr-intake-add]')
      .find((b) => b.getAttribute('data-wr-intake-add') === '1').trigger('click');
    slotA.querySelector('#wr-add-name').value = 'Cedar Spring';
    slotA.querySelector('#wr-add-source-save').trigger('click');
    const scopeA = intakeEntry() && intakeEntry().trip;
    t.assert(!!scopeA && intakeEntry().waterL === 1,
      'the logged litre is stamped with the trip it was consumed on');
    // NB: the mock slot caches its control elements, so every re-wire adds a
    // listener to the same node and one click can run a handler twice — assert
    // on the STAMP (every entry carries this trip), not on the entry count.
    const manualA = (raw('wr_manual_pois') || {}).water || [];
    t.assert(manualA.length >= 1 && manualA.every((m) => m.trip === scopeA && m.name === 'Cedar Spring'),
      'a hand-added source is stamped with the trip it was added on');
    t.assert(/Cedar Spring/.test(slotA.querySelector('.wr-body').innerHTML),
      'the source is listed on the trip it was added on');

    // ── Trip B (a NEW trip): the radar must start clean.
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_B));
    const slotB = createMockElement('div');
    sandbox.mountWaterRadarWidget(slotB);
    t.assert(slotB.innerHTML.includes('0.0 L') && !slotB.innerHTML.includes('1.0 L'),
      'the intake log starts at 0.0 L for the new trip');
    t.assert(!/Cedar Spring/.test(slotB.innerHTML) && !slotB.innerHTML.includes('MANUAL'),
      'the previous trip\'s hand-added source is not listed on the new trip');
    t.assert(slotB.innerHTML.includes('No water-supply waypoints on this route yet'),
      'the new trip gets its own (honest) empty state');

    // The ✕ on the new trip's empty log must not delete the OTHER trip's day.
    slotB.querySelectorAll('[data-wr-intake-clear]')[0].trigger('click');
    t.assert(!!intakeEntry() && intakeEntry().waterL === 1,
      '"clear today\'s log" never deletes another trip\'s day entry');

    // ── Back to trip A: its own state is still there (nothing was destroyed).
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_A));
    const slotA2 = createMockElement('div');
    sandbox.mountWaterRadarWidget(slotA2);
    t.assert(slotA2.innerHTML.includes('1.0 L'), 'returning to the trip finds its logged litre again');
    t.assert(/Cedar Spring/.test(slotA2.innerHTML), 'and its hand-added source');

    // ── Legacy data (stored before the trip field existed) is adopted by the
    // trip that reads it first instead of disappearing on upgrade.
    const { sandbox: sl } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (20 * 60 * 1000)
    });
    const day = (() => {
      const d = new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    })();
    sl.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_A));
    sl.localStorage.setItem('td_water_intake_log', JSON.stringify({ [day]: { waterL: 2, foodG: 300 } }));
    sl.localStorage.setItem('wr_manual_pois', JSON.stringify({ water: [{ id: 'm-legacy', name: 'Old Spring', note: '', ts: 1 }] }));
    const slotL = createMockElement('div');
    sl.mountWaterRadarWidget(slotL);
    t.assert(slotL.innerHTML.includes('2.0 L'), 'an unstamped (pre-scoping) day entry is shown, not thrown away');
    t.assert(/Old Spring/.test(slotL.innerHTML), 'an unstamped (pre-scoping) manual source is shown too');
    const adopted = JSON.parse(sl.localStorage.getItem('td_water_intake_log'))[day];
    t.assert(!!adopted.trip, 'reading it adopts the legacy entry onto the current trip');
    const adoptedManual = JSON.parse(sl.localStorage.getItem('wr_manual_pois')).water[0];
    t.assert(!!adoptedManual.trip, 'the legacy manual source is adopted the same way');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
