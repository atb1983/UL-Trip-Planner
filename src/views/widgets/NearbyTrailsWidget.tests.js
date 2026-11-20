/**
 * NearbyTrailsWidget.tests.js — Nearby Trails POIs widget tests.
 * =============================================================
 *
 * Tests:
 *   1. Module structure & exports
 *   2. BaseWidget chrome compliance (header + container + labelledBy)
 *   3. Mount rendering (Hero carry recommendation, water sources, mini preview)
 *   4. Verified vs seasonal status cards
 *   5. Unmount & cleanup
 *
 * Run: node src/views/widgets/NearbyTrailsWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'NearbyTrailsWidget.mjs'), 'utf8');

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
    _allTabs: undefined,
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
    set innerHTML(v) { this._innerHTML = String(v); this._allTabs = undefined; },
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
      if (selector.startsWith('[data-wr-cat="')) {
        var catId = selector.match(/data-wr-cat="([^"]+)"/)?.[1];
        if (catId && this._allTabs) {
          return this._allTabs.find(function(t) { return t.getAttribute('data-wr-cat') === catId; }) || null;
        }
        return null;
      }
      if (selector === '#wr-add-name') return this._addName || (this._addName = _mockInput(''));
      if (selector === '#wr-add-note') return this._addNote || (this._addNote = _mockInput(''));
      if (selector === '#wr-add-source-toggle') return this._addToggle || (this._addToggle = createMockElement('button'));
      if (selector === '#wr-add-source-form') return this._addForm || (this._addForm = createMockElement('div'));
      if (selector === '#wr-add-source-save') return this._addSave || (this._addSave = createMockElement('button'));
      if (selector === '#wr-add-source-cancel') return this._addCancel || (this._addCancel = createMockElement('button'));
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-wr-cat]') {
        if (this._allTabs === undefined) {
          this._allTabs = [];
          if (this._innerHTML) {
            var re = /data-wr-cat="([^"]+)"/g;
            var m;
            while ((m = re.exec(this._innerHTML)) !== null) {
              var b = createMockElement('button');
              b.setAttribute('data-wr-cat', m[1]);
              this._allTabs.push(b);
            }
          }
        }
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
      if (selector === '[data-wr-plan-log]') {
        // CACHED per markup: the wiring binds listeners to the objects returned
        // at mount, so a fresh parse per query would hand the test a button with
        // no handler (the same reason the intake buttons are cached below).
        if (this._planBtns && this._planSig === this._innerHTML) return this._planBtns;
        const btns = [];
        const rePlan = /<button[^>]*data-wr-plan-log="([^"]+)"[^>]*>/g;
        let mPlan;
        while ((mPlan = rePlan.exec(this._innerHTML)) !== null) {
          const b = createMockElement('button');
          b.setAttribute('data-wr-plan-log', mPlan[1].replace(/&amp;/g, '&'));
          if (/data-wr-plan-water="1"/.test(mPlan[0])) b.setAttribute('data-wr-plan-water', '1');
          btns.push(b);
        }
        this._planBtns = btns;
        this._planSig = this._innerHTML;
        return btns;
      }
      if (selector === '[data-wr-intake-clear]') {
        if (!this._clearBtn) {
          const b = createMockElement('button');
          b.setAttribute('data-wr-intake-clear', 'water');
          this._clearBtn = b;
        }
        return [this._clearBtn];
      }
      if (selector === '[data-wr-meals-open]') {
        // CACHED per markup, like the plan buttons: the handler binds to the
        // object returned at mount.
        if (this._mealBtns && this._mealSig === this._innerHTML) return this._mealBtns;
        const btns = [];
        if (this._innerHTML && this._innerHTML.indexOf('data-wr-meals-open') !== -1) {
          const b = createMockElement('button');
          b.setAttribute('data-wr-meals-open', '1');
          btns.push(b);
        }
        this._mealBtns = btns;
        this._mealSig = this._innerHTML;
        return btns;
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

  const defaultGlobals = {
    BaseWidget: mockBaseWidget,
    WidgetRegistry: {
      register: (name, desc) => { registered[name] = desc; }
    },
    localStorage: mockLocalStorage,
    RouteUiHelpers: {
      POINT_TYPES: [
        { key: 'landmark', icon: '🏛️', labelKey: 'panel.map.pointTypeLandmark' },
        { key: 'water', icon: '💧', labelKey: 'panel.map.pointTypeWater' },
        { key: 'shelter', icon: '🛖', labelKey: 'panel.map.pointTypeShelter' },
        { key: 'food', icon: '🍽️', labelKey: 'panel.map.pointTypeFood' },
        { key: 'summit', icon: '⛰️', labelKey: 'panel.map.pointTypeSummit' },
        { key: 'trailhead', icon: '🥾', labelKey: 'panel.map.pointTypeTrailhead' },
        { key: 'hazard', icon: '⚠️', labelKey: 'panel.map.pointTypeHazard' }
      ],
      migratePointType: (k) => k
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
      RouteUiHelpers: {
        POINT_TYPES: [
          { key: 'landmark', icon: '🏛️', labelKey: 'panel.map.pointTypeLandmark' },
          { key: 'water', icon: '💧', labelKey: 'panel.map.pointTypeWater' },
          { key: 'shelter', icon: '🛖', labelKey: 'panel.map.pointTypeShelter' },
          { key: 'food', icon: '🍽️', labelKey: 'panel.map.pointTypeFood' },
          { key: 'summit', icon: '⛰️', labelKey: 'panel.map.pointTypeSummit' },
          { key: 'trailhead', icon: '🥾', labelKey: 'panel.map.pointTypeTrailhead' },
          { key: 'hazard', icon: '⚠️', labelKey: 'panel.map.pointTypeHazard' }
        ],
        migratePointType: (k) => k
      },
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
    t.assert(typeof sandbox.mountNearbyTrailsWidget === 'function', 'mountNearbyTrailsWidget exported on window');
    t.assert(typeof sandbox.unmountNearbyTrailsWidget === 'function', 'unmountNearbyTrailsWidget exported on window');
    t.assert(typeof sandbox.refreshNearbyTrailsWidget === 'function', 'refreshNearbyTrailsWidget exported on window');
    t.assert(registered.NearbyTrails != null, 'Registered in WidgetRegistry as NearbyTrails');
    t.assert(typeof registered.NearbyTrails.mount === 'function', 'WidgetRegistry entry has mount');
  });

  await tester.group('2. BaseWidget Compliance & Mounting', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);

    t.assert(slot.innerHTML.includes('nearby-trails-widget'), 'Rendered with nearby-trails-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="nearby-trails-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('Nearby Trails POIs'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('wr-mini-preview'), 'Included collapsed mini-preview state');
    // No dummy data (user request): without route waypoints the widget
    // renders an honest empty state — never the old sample sources.
    t.assert(!slot.innerHTML.includes('Emerald Creek Spring'), 'No fabricated water sources without route data');
    t.assert(slot.innerHTML.includes('No water points'),
      'Honest empty state when no water waypoints exist');

    // ── ONE empty state per card (user report: "we repeat that we don't have
    // waypoints many times"). The old card said it four times at once: the
    // header chip, the hero sub, the list's own line, and (in mini) the
    // capsule. The body states it once, with the action, in the place the
    // data would have been.
    const emptyHits = (slot.innerHTML.match(/No water points/gi) || []).length;
    t.assert(emptyHits === 1,
      'the empty state is stated exactly once in the body (got ' + emptyHits + ')');
    t.assert(!/NO SOURCES TAGGED/i.test(slot.innerHTML),
      'the header carries no empty badge (the body states it)');
    // Class names appear in the widget's own <style> block too, so the absence
    // checks look for the ELEMENT, not the selector text.
    t.assert(slot.innerHTML.indexOf('class="wr-hero-carry"') === -1,
      'no hero block with no source to state (its label/value/badge all claim a source)');
    t.assert(slot.innerHTML.indexOf('class="wr-poi-list"') === -1,
      'no empty list box under a hero line saying the same thing');
    t.assert(slot.innerHTML.includes('role="status"'), 'the empty statement is announced (role=status)');
  });

  // User request: mention nearby POIs, make the water/meal logging simpler and
  // more visual, surface the next recommendation, and keep the full planner one
  // tap away.
  await tester.group('2b. On-trail logging: nearby POI, visual intake, next meal + planner door', (t) => {
    const PANEL = [];
    const { sandbox } = runSandbox({
      globalShowPanel: function (id) { PANEL.push(id); return true; }
    });
    sandbox.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ tripState: 'active' }));
    sandbox.localStorage.setItem('mission_deployed_at', String(Date.now() - 3600000));
    // A picked plan — one breakfast, one dinner, nothing consumed yet.
    sandbox.MealLibrary = {
      getSelection: function () { return { b: 1, d: 1 }; },
      surfaceTripKey: function () { return 'trip-1'; },
      mealTripKey: function () { return 'trip-1'; },
      listLibrary: function () {
        return [
          { id: 'b', name: 'Muesli, cold-soak', grams: 125, slot: 'breakfast' },
          { id: 'd', name: 'Bean stew', grams: 140, slot: 'dinner' },
        ];
      },
    };
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, {
      waypoints: [
        { name: 'Trailhead', lat: 40.0, lon: -3.0, pointType: 'trailhead' },
        { name: 'Spring', lat: 40.1, lon: -3.1, pointType: 'water' },
        { name: 'Shelter rock', lat: 40.3, lon: -3.3, pointType: 'shelter' },
      ],
    });
    const html = slot.innerHTML;
    const nearIdx = html.indexOf('class="wr-nearest"');
    const near = nearIdx === -1 ? '' : html.slice(nearIdx, nearIdx + 300);
    t.assert(near.indexOf('Spring') !== -1 && near.indexOf('Nearest tagged point') !== -1,
      'the card names the nearest tagged point of the open category (got ' + near.replace(/\s+/g, ' ').slice(0, 160) + ')');
    t.assert(near.indexOf('Shelter rock') === -1,
      'and it keeps the tab\u2019s own category (no water content on a shelter tab)');
    t.assert(html.indexOf('wr-intake-pip') !== -1 && html.indexOf('wr-intake-tile') !== -1,
      'intake reads as quarter pips + one tap tile per increment');
    t.assert(html.indexOf('wr-intake-toGo') !== -1,
      'and states what is left of today\'s plan');
    t.assert(html.indexOf(' is-next') !== -1 && html.indexOf('Next up') !== -1,
      'the first unconsumed plan row is tagged as the next one');
    t.assert(html.indexOf('wr-plan-slot') !== -1 && html.indexOf('Breakfast') !== -1,
      'plan rows state their meal slot from the library');
    const doors = slot.querySelectorAll('[data-wr-meals-open]');
    t.assert(doors.length === 1, 'the plan section carries ONE meal-planner door');
    doors[0].trigger('click');
    t.assert(PANEL.length === 1 && PANEL[0] === 'hydration-and-nutrition',
      'the door opens the shared hydration & nutrition panel (got ' + JSON.stringify(PANEL) + ')');
  });

  await tester.group('4. PR-TF.4 resource category tabs', (t) => {
    // Dynamic tabs: only categories that have POIs are rendered.
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, {
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.02, lon: -3.02, name: 'Cedar Spring', type: 'waypt', pointType: 'water' },
        { lat: 40.03, lon: -3.03, name: 'Ridge Hut', type: 'waypt', pointType: 'shelter' },
        { lat: 40.04, lon: -3.04, name: 'General Store', type: 'waypt', pointType: 'food' },
        { lat: 40.05, lon: -3.05, name: 'Old Tower', type: 'waypt', pointType: 'landmark' }
      ]
    });

    t.assert(slot.innerHTML.includes('wr-tab'), 'Renders category tab bar');
    // Legacy-leak neutralization (AGENTS.md §5.2): the unscoped global
    // `input, select, button { margin-top:25px; width:100% }` rule in
    // Styles.html pushes tabs down / stretches them — the tab CSS must
    // self-neutralize with margin/width/height resets.
    t.assert(/\.wr-tab\{margin:0;width:auto;height:auto;padding:5px 9px/.test(mjsSrc),
      '.wr-tab neutralizes the legacy button margin/width leak (no downward push, no full-width stretch)');
    t.assert(slot.innerHTML.includes('data-wr-cat="water"'), 'Water tab present (has POIs)');
    t.assert(slot.innerHTML.includes('data-wr-cat="shelter"'), 'Shelter tab present (has POIs)');
    t.assert(slot.innerHTML.includes('data-wr-cat="food"'), 'Food tab present (has POIs)');
    t.assert(slot.innerHTML.includes('data-wr-cat="landmark"'), 'Landmark tab present (has POIs)');
    // Categories with no POIs are hidden.
    t.assert(!slot.innerHTML.includes('data-wr-cat="summit"'), 'Summit tab hidden (no POIs)');
    t.assert(!slot.innerHTML.includes('data-wr-cat="trailhead"'), 'Trailhead tab hidden (no POIs)');
    t.assert(!slot.innerHTML.includes('data-wr-cat="hazard"'), 'Hazard tab hidden (no POIs)');

    // Clicking the Shelter tab shows the shelter waypoint.
    const shelterTab = slot.querySelector('[data-wr-cat="shelter"]');
    t.assert(shelterTab != null, 'Found shelter tab');
    shelterTab.trigger('click');
    const body = slot.querySelector('.wr-body');
    t.assert(body && body.innerHTML.includes('Ridge Hut'),
      'Shelter tab shows shelter waypoint after switching');
    t.assert(body && (/data-wr-cat="shelter"/.test(body.innerHTML) || body.innerHTML.includes('wr-tab')),
      'Re-rendered body carries the tab bar' );
  });

  await tester.group('5. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountNearbyTrailsWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  // ── Route-derived entries (user request) ───────────────────────────
  await tester.group('6. Entries come from the route waypoints by point type', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, {
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.02, lon: -3.02, name: 'Cedar Spring', type: 'waypt', pointType: 'water' },
        { lat: 40.03, lon: -3.03, name: 'Ridge Hut', type: 'waypt', pointType: 'shelter' },
        { lat: 40.04, lon: -3.04, name: 'Peak View', type: 'dest', pointType: 'summit' }
      ]
    });
    t.assert(slot.innerHTML.includes('Cedar Spring'), 'Water-tagged waypoint renders as a water source');
    t.assert(/\+[\d.]+ km/.test(slot.innerHTML), 'Water entry shows km-along-route distance');
    t.assert(!slot.innerHTML.includes('>Peak View<'), 'Non-water waypoints are NOT listed on the water tab');
    t.assert(!slot.innerHTML.includes('>Ridge Hut<'), 'Shelter waypoint is NOT listed on the water tab');

    // The Shelter tab lists the shelter-tagged waypoint instead.
    const shelterTab = slot.querySelector('[data-wr-cat="shelter"]');
    shelterTab.trigger('click');
    const body = slot.querySelector('.wr-body');
    t.assert(body.innerHTML.includes('Ridge Hut'), 'Shelter-tagged waypoint appears on the shelter tab');
    t.assert(!body.innerHTML.includes('Cedar Spring'), 'Water waypoint is NOT listed on the shelter tab');

    // The Summit tab lists the summit-tagged waypoint.
    const summitTab = slot.querySelector('[data-wr-cat="summit"]');
    summitTab.trigger('click');
    const bodySummit = slot.querySelector('.wr-body');
    t.assert(bodySummit.innerHTML.includes('Peak View'), 'Summit-tagged waypoint appears on the summit tab');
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
    sandbox.mountNearbyTrailsWidget(slot, { poi: pois });
    t.assert(slot.innerHTML.includes('Route Spring'), 'Injected water POI renders');
    t.assert(slot.innerHTML.includes('+99 km'), 'Supplied km kept (never fabricated)');

    // No route waypoints anywhere → honest empty state, no dummy sources.
    const { sandbox: sb2 } = runSandbox();
    const slot2 = createMockElement('div');
    sb2.mountNearbyTrailsWidget(slot2);
    t.assert(!slot2.innerHTML.includes('Emerald Creek Spring')
      && slot2.innerHTML.includes('No water points'),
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
    sandbox.mountNearbyTrailsWidget(slot, {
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
    sb2.mountNearbyTrailsWidget(slot2, {
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.1, lon: -3.1, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
      ]
    });
    // Note: the injected <style> always contains the `.wr-carry` CSS —
    // assert on the RENDERED element (class="wr-carry" node), not the CSS.
    t.assert(!/class="wr-carry"/.test(slot2.innerHTML),
      'No carry line when no hydration scenario pace exists');

    // Resupply consequence: ONE line read from the engine's own legs (user
    // request 2026-11-20). This card is the on-trail surface; the plan stays
    // with the engine, so the line states the next stop's shortfall and stop
    // and never renders a second plan.
    const hscResupply = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({
        perPersonWaterRate: 0.5,
        resupply: {
          totalResupplyPoints: 1,
          legsNeedingResupply: [
            { leg: 1, days: 0.4, waterShortfallL: 1.4, foodShortfallKg: 0.45, nextStopLabel: 'Mountain Store' }
          ]
        },
        scenario: { duration: 10 }
      })
    };
    const { sandbox: sr } = runSandbox({ HydrationScenarioCalculator: hscResupply });
    const slotR = createMockElement('div');
    sr.mountNearbyTrailsWidget(slotR, {});
    t.assert(/class="wr-resupply"/.test(slotR.innerHTML),
      'the resupply consequence renders as its own line');
    t.assert(slotR.innerHTML.indexOf('1.4L water') !== -1
      && slotR.innerHTML.indexOf('Mountain Store') !== -1,
      'the line names the engine\'s shortfall and the stop it runs to');
    t.assert(slotR.innerHTML.indexOf('data-wr-intake-add') === -1
      || slotR.innerHTML.indexOf('wr-resupply') < slotR.innerHTML.indexOf('data-wr-intake-add'),
      'it sits above the logging controls (a consequence, not a button)');

    // No legs → no line: the card never invents a stop to resupply at.
    const hscNoLegs = Object.assign({}, hscResupply, {
      calculate: () => ({ resupply: { totalResupplyPoints: 1, legsNeedingResupply: [] } })
    });
    const { sandbox: snl } = runSandbox({ HydrationScenarioCalculator: hscNoLegs });
    const slotNL = createMockElement('div');
    snl.mountNearbyTrailsWidget(slotNL, {});
    t.assert(!/class="wr-resupply"/.test(slotNL.innerHTML),
      'no legs means no resupply line');
  });

  // ── Nutrition carry on the food tab (user request) ─────────────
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
    sandbox.mountNearbyTrailsWidget(slot, { category: 'food', waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.058, lon: -3.058, name: 'Mountain Store', type: 'waypt', pointType: 'food' }
    ] });
    t.assert(slot.innerHTML.indexOf('Carry between resupplies:') !== -1,
      'food tab shows a food carry recommendation (kg)');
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
    sw.mountNearbyTrailsWidget(slotW, {});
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
    sa.mountNearbyTrailsWidget(slotA, { waypoints: approachWp });
    // NB: the injected <style> always contains the `.wr-alert` CSS rule —
    // assert on the RENDERED node (class="wr-alert"), not a bare substring.
    t.assert(slotA.innerHTML.indexOf('class="wr-alert"') !== -1 &&
      slotA.innerHTML.indexOf('Refill ahead:') !== -1,
      'live trip + next source just ahead → approach alert renders');
    t.assert(/Refill ahead: Cedar Spring ~[\d.]+ km/.test(slotA.innerHTML),
      'approach alert names the upcoming source + remaining km');

    const { sandbox: sn } = runSandbox({ HydrationScenarioCalculator: hscWithFood });
    const slotN = createMockElement('div');
    sn.mountNearbyTrailsWidget(slotN, { waypoints: approachWp });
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
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: wp });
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
    sl.mountNearbyTrailsWidget(slotL, { waypoints: wp });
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
    const gt = (k) => ({ 'widget.nearbyTrails.carryLabel': 'CARRY-BETWEEN', 'widget.nearbyTrails.carryStartLabel': 'CARRY-START' }[k] || k);
    const { sandbox: si } = runSandbox({ HydrationScenarioCalculator: hscStub, globalT: gt });
    const slotI = createMockElement('div');
    si.mountNearbyTrailsWidget(slotI, { waypoints: wp });
    t.assert(slotI.innerHTML.includes('CARRY-START') && !slotI.innerHTML.includes('CARRY-BETWEEN'),
      'pre-launch carry resolves the carryStartLabel i18n key (never the between-fills copy)');
    const { sandbox: siL } = runSandbox({ HydrationScenarioCalculator: hscStub, globalT: gt, mission_deployed_at: liveAgo4 });
    const slotIL = createMockElement('div');
    siL.mountNearbyTrailsWidget(slotIL, { waypoints: wp });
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
  await tester.group('10. A new trip starts the radar clean (intake only)', (t) => {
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

    // ── Trip A: log 1 L.
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_A));
    const slotA = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slotA);
    slotA.querySelectorAll('[data-wr-intake-add]')
      .find((b) => b.getAttribute('data-wr-intake-add') === '1').trigger('click');
    const scopeA = intakeEntry() && intakeEntry().trip;
    t.assert(!!scopeA && intakeEntry().waterL === 1,
      'the logged litre is stamped with the trip it was consumed on');

    // ── Trip B (a NEW trip): the radar must start clean.
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_B));
    const slotB = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slotB);
    t.assert(slotB.innerHTML.includes('0.0 L') && !slotB.innerHTML.includes('1.0 L'),
      'the intake log starts at 0.0 L for the new trip');
    t.assert(slotB.innerHTML.includes('No water points'),
      'the new trip gets its own (honest) empty state');

    // The ✕ on the new trip's empty log must not delete the OTHER trip's day.
    slotB.querySelectorAll('[data-wr-intake-clear]')[0].trigger('click');
    t.assert(!!intakeEntry() && intakeEntry().waterL === 1,
      '"clear today\'s log" never deletes another trip\'s day entry');

    // ── Back to trip A: its own state is still there (nothing was destroyed).
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_A));
    const slotA2 = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slotA2);
    t.assert(slotA2.innerHTML.includes('1.0 L'), 'returning to the trip finds its logged litre again');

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
    const slotL = createMockElement('div');
    sl.mountNearbyTrailsWidget(slotL);
    t.assert(slotL.innerHTML.includes('2.0 L'), 'an unstamped (pre-scoping) day entry is shown, not thrown away');
    const adopted = JSON.parse(sl.localStorage.getItem('td_water_intake_log'))[day];
    t.assert(!!adopted.trip, 'reading it adopts the legacy entry onto the current trip');
  });

  // THE INTAKE TARGET IS THE PLAN'S NUMBER, NOT A DEFAULT OUTING (user report
  // 2026-11: "the recommendation is different than what the meal and hydration
  // water cell is saying ... it should match"). The row built its scenario from
  // an EMPTY draft, so a 2 h 24 trip was judged as the engine's 8 h default and
  // the wrap said 1.6 L rec while the Water Carry cell said 0.4 L. Both now read
  // the same trip plan, and a confirmed step wins on both.
  await tester.group('11. the intake target matches the plan\u2019s Water Carry', (t) => {
    const seen = [];
    const hsc = {
      tripDraftScenario: (draft) => { seen.push(draft); return { duration: 2.4, activity: (draft && draft.activity) || 'walk' }; },
      calculate: () => ({ humanWater: 0.4, totalWater: 0.4, foodKg: 0.2, scenario: { duration: 2.4 } }),
    };
    const TRIP = { origin: 'Boulder', destination: 'Flatiron', startDate: '2026-11-18T13:48', durationDays: 1, activity: 'hike' };
    const { sandbox } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
    });
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP));
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);
    t.assert(slot.innerHTML.includes('/ 0.4 L rec'),
      'the water target states the plan\u2019s 0.4 L (got '
        + ((slot.innerHTML.match(/\/ [\d.]+ L rec/g) || ['none']).join(' | ')) + ')');
    t.assert(!slot.innerHTML.includes('/ 1.6 L rec'),
      'and not the default 8 h outing\u2019s figure');
    t.assert(seen.some((d) => d && d.activity === 'hike' && d.startDate === '2026-11-18T13:48'),
      'the scenario is built from THIS trip\u2019s draft (got ' + JSON.stringify(seen) + ')');

    // A stepped Water Carry is the amount the person CONFIRMED — the planner is
    // its only writer and the Water Carry cell states it, so this row must too.
    sandbox.localStorage.setItem('td_hnp_plan_adjust', JSON.stringify({ 'trip:1': { water: 1 } }));
    sandbox.MealLibrary = { surfaceTripKey: () => 'trip:1' };
    const slot2 = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot2);
    t.assert(slot2.innerHTML.includes('/ 1.0 L rec'),
      'a confirmed Water Carry wins over the engine figure (got '
        + ((slot2.innerHTML.match(/\/ [\d.]+ L rec/g) || ['none']).join(' | ')) + ')');
  });

  // THE PLAN'S OWN ROWS ARE LOGGABLE HERE (user requests 2026-11: "show the
  // plugin's plan rows inside the Nearby Trails widget so logging and meals
  // happen in one place" and "let the widget log a specific picked meal instead
  // of grams that cover meals smallest-first"). Each row is ONE button that
  // writes THAT item's consumed flag — a specific meal, never a grams budget.
  await tester.group('12. the widget lists the plan rows and logs the row you press', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      calculate: () => ({ humanWater: 0.4, totalWater: 0.4 }),
      deriveHydrationRows: () => ([
        { name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, _hydKey: 'water' },
      ]),
    };
    const mealLib = {
      surfaceTripKey: () => 'trip:1',
      getSelection: () => ({ oat: 1 }),
      listLibrary: () => ([{ id: 'oat', name: 'Oats & nuts', grams: 120 }]),
    };
    const { sandbox } = runSandbox({
      HydrationScenarioCalculator: hsc,
      MealLibrary: mealLib,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
    });
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Boulder', destination: 'Flatiron', startDate: '2026-11-18T13:48', durationDays: 1, activity: 'hike',
    }));
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);
    t.assert(slot.innerHTML.indexOf('From your plan') !== -1, 'the card states the plan section');
    t.assert(slot.innerHTML.indexOf('data-wr-plan-log="Water Carry 0.4L"') !== -1,
      'the water carry is a loggable row');
    t.assert(slot.innerHTML.indexOf('data-wr-plan-log="Oats &amp; nuts"') !== -1,
      'and so is the picked meal (attribute-escaped)');

    const d = new Date();
    const isoDay = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0');

    // A WATER ROW STATES ITS LITRES IN TODAY'S LOG (user request 2026-11: "make
    // pressing the widget's water plan row also add its litres to today's logged
    // intake"), and takes them back when it is unticked — one gesture, one total.
    const dayWater = () => {
      const map = JSON.parse(sandbox.localStorage.getItem('td_water_intake_log') || '{}');
      const keys = Object.keys(map);
      return keys.length ? Number(map[keys[0]].waterL) || 0 : 0;
    };
    slot.querySelectorAll('[data-wr-plan-log]')
      .find((b) => b.getAttribute('data-wr-plan-log') === 'Water Carry 0.4L')
      .trigger('click');
    t.assert(dayWater() === 0.4, 'the water row adds the 0.4 L it states (got ' + dayWater() + ')');
    // The card is re-mounted, so the assertion is about what a fresh paint reads
    // from the log (the harness slot keeps its mount markup after a body repaint).
    const afterWater = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(afterWater);
    t.assert(/wr-intake-val">0\.4 L/.test(afterWater.innerHTML),
      'and the card states the new total (got '
        + (afterWater.innerHTML.match(/wr-intake-val">[^<]*/) || ['none'])[0] + ')');
    slot.querySelectorAll('[data-wr-plan-log]')
      .find((b) => b.getAttribute('data-wr-plan-log') === 'Water Carry 0.4L')
      .trigger('click');
    t.assert(dayWater() === 0, 'unticking takes the same litres back (got ' + dayWater() + ')');

    const mealBtn = slot.querySelectorAll('[data-wr-plan-log]')
      .find((b) => b.getAttribute('data-wr-plan-log') === 'Oats & nuts');
    mealBtn.trigger('click');
    const state = JSON.parse(sandbox.localStorage.getItem('td_hnp_consumption_state') || '{}');
    t.assert(state[isoDay] && state[isoDay]['Oats & nuts'] === true,
      'pressing the meal marks THAT meal consumed (got ' + JSON.stringify(state) + ')');
    t.assert(!state[isoDay]['Water Carry 0.4L'],
      'and nothing else — a specific row, not a grams budget');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
