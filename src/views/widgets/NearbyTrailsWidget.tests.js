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
// THE FUELLING SUMMARY MOVED (user instruction 2026-12-12): its markup and its
// fixtures stay, its host changed. `TripFuelSummary.mjs` is evaluated in the same
// sandbox, so every group below still states the figures the block states — from
// the module that now owns it.
const fuelSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripFuelSummary.mjs'), 'utf8');
function summaryHtml(ctx) {
  try { return String(vm.runInContext('renderTripFuelSummary({})', ctx) || ''); } catch (_) { return ''; }
}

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
      if (selector === '[data-wr-poi-lat]') {
        // Parsed from the markup like the CTA buttons, so a test can press the
        // row the card actually rendered.
        if (this._poiRows && this._poiSig === this._innerHTML) return this._poiRows;
        const rows = [];
        const rePoi = /<div class="wr-source-card wr-source-card--poi[^"]*"[^>]*data-wr-poi-lat="([^"]+)"[^>]*data-wr-poi-lon="([^"]+)"[^>]*>/g;
        let mPoi;
        while ((mPoi = rePoi.exec(this._innerHTML)) !== null) {
          const r = createMockElement('div');
          r.setAttribute('data-wr-poi-lat', mPoi[1]);
          r.setAttribute('data-wr-poi-lon', mPoi[2]);
          const nm = mPoi[0].match(/data-wr-poi-name="([^"]*)"/);
          if (nm) r.setAttribute('data-wr-poi-name', nm[1]);
          rows.push(r);
        }
        this._poiRows = rows;
        this._poiSig = this._innerHTML;
        return rows;
      }
      if (selector === '[data-wr-cta]') {
        if (this._ctaBtns && this._ctaSig === this._innerHTML) return this._ctaBtns;
        const btns = [];
        const reCta = /<button[^>]*data-wr-cta="([^"]+)"[^>]*>/g;
        let mCta;
        while ((mCta = reCta.exec(this._innerHTML)) !== null) {
          const b = createMockElement('button');
          b.setAttribute('data-wr-cta', mCta[1]);
          const nameM = mCta[0].match(/data-wr-cta-name="([^"]*)"/);
          if (nameM) b.setAttribute('data-wr-cta-name', nameM[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
          if (/data-wr-cta-water="1"/.test(mCta[0])) b.setAttribute('data-wr-cta-water', '1');
          const adviceM = mCta[0].match(/data-wr-cta-advice="([^"]*)"/);
          if (adviceM) b.setAttribute('data-wr-cta-advice', adviceM[1]);
          const mlM = mCta[0].match(/data-wr-cta-ml="(\d+)"/);
          if (mlM) b.setAttribute('data-wr-cta-ml', mlM[1]);
          const whatM = mCta[0].match(/data-wr-cta-what="([^"]*)"/);
          if (whatM) b.setAttribute('data-wr-cta-what', whatM[1].replace(/&amp;/g, '&'));
          btns.push(b);
        }
        this._ctaBtns = btns;
        this._ctaSig = this._innerHTML;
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
  vm.runInContext(stripEsm(fuelSrc), ctx);
  return { sandbox: sandbox.window, registered, ctx };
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
    t.assert(slot.innerHTML.includes('widget-mini-preview'), 'Includes the canonical collapsed mini-preview class');
    t.assert(slot.innerHTML.indexOf('class="widget-mini-preview') !== -1, 'Collapsed preview is a direct canonical preview block');
    // No dummy data (user request): without route waypoints the widget
    // renders an honest empty state — never the old sample sources.
    t.assert(!slot.innerHTML.includes('Emerald Creek Spring'), 'No fabricated water sources without route data');
    t.assert(slot.innerHTML.includes('No points of interest'),
      'Honest empty state when no water waypoints exist');

    // ── ONE empty state per card (user report: "we repeat that we don't have
    // waypoints many times"). The old card said it four times at once: the
    // header chip, the hero sub, the list's own line, and (in mini) the
    // capsule. The body states it once, with the action, in the place the
    // data would have been.
    const emptyHits = (slot.innerHTML.match(/No points of interest/gi) || []).length;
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

  // Simplified widget: big next-recommendation CTAs + nearby POIs.
  await tester.group('2b. Simplified CTAs: next water/food/resupply and nearby POIs', (t) => {
    const PANEL = [];
    const { sandbox } = runSandbox({
      globalShowPanel: function (id) { PANEL.push(id); return true; }
    });
    sandbox.localStorage.setItem('td_active_trip_confirm_state', JSON.stringify({ tripState: 'active' }));
    sandbox.localStorage.setItem('mission_deployed_at', String(Date.now() - 3600000));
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
    t.assert(html.indexOf('wr-cta-stack') !== -1, 'renders big CTA stack');
    t.assert(html.indexOf('data-wr-cta="food"') !== -1, 'renders next food CTA');
    t.assert(html.indexOf('Muesli, cold-soak') !== -1, 'food CTA shows next unconsumed meal');
    t.assert(html.indexOf('wr-pois') !== -1, 'renders nearby POIs section');
    t.assert(html.indexOf('Spring') !== -1, 'nearby POIs state the NEAREST tagged water source');
    // The card lists the nearest few and badges the total (user request
    // 2026-12-12: "if available, show at least POIs"); the fuller list lives in
    // the Near by POIs panel.
    t.assert(html.indexOf('Shelter rock') !== -1,
      'the card lists the nearby sources, not one');
    const totalM = html.match(/class="wr-pois-count"[^>]*>(\d+)</);
    t.assert(!!totalM && Number(totalM[1]) >= 2,
      'and the badge states how many were detected in total (got ' + (totalM && totalM[1]) + ')');

    const ctas = slot.querySelectorAll('[data-wr-cta]');
    const foodCta = ctas.find(function (b) { return b.getAttribute('data-wr-cta') === 'food'; });
    t.assert(!!foodCta, 'food CTA is clickable');
    // The ADVANCE is written by the day surface, not by this press (audit
    // 2026-12-03): the card states the plan, it never logs it — so a taken
    // meal moves the recommendation when the day's log records it.
    t.assert(/data-wr-cta-open="meals"/.test(slot.innerHTML),
      'the food press is a door into the day log, where the plan advances');
  });

  await tester.group('4. Nearby POIs list', (t) => {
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
    const html = slot.innerHTML;
    t.assert(html.includes('wr-pois'), 'renders nearby POIs section');
    t.assert(html.includes('Cedar Spring'), 'shows the nearest POI');
    const totalM = html.match(/class="wr-pois-count"[^>]*>(\d+)</);
    t.assert(!!totalM && Number(totalM[1]) === 4,
      'and badges the total detected across types (got ' + (totalM && totalM[1]) + ')');
    t.assert(!html.includes('Old Tower'), 'without listing the further ones — the panel does');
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
    const html = slot.innerHTML;
    t.assert(html.includes('Cedar Spring'), 'the nearest tagged waypoint renders as the row');
    const counted = html.match(/class="wr-pois-count"[^>]*>(\d+)</);
    t.assert(!!counted && Number(counted[1]) === 3,
      'all three tagged types are counted (water, shelter, summit) — got ' + (counted && counted[1]));
    t.assert(/\+[\d.]+ km/.test(html), 'the row shows its km-along-route distance');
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
      && slot2.innerHTML.includes('No points of interest'),
      'No route/poi → honest empty state, no dummy sources');
  });

  // ── Segment-aware carry estimate (user request) ───────────────────
  await tester.group('8. Resupply CTA from hydration scenario', (t) => {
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
    // ON TRAIL: the resupply CTA belongs to trail mode (pre-trip shows the
    // fuelling summary instead), so this group deploys the trip.
    const { sandbox: sr } = runSandbox({ HydrationScenarioCalculator: hscResupply, mission_deployed_at: Date.now() - 3600000 });
    const slotR = createMockElement('div');
    sr.mountNearbyTrailsWidget(slotR, {});
    t.assert(slotR.innerHTML.indexOf('data-wr-cta="resupply"') !== -1, 'resupply CTA renders');
    t.assert(slotR.innerHTML.indexOf('Mountain Store') !== -1, 'resupply CTA names the stop');
    t.assert(slotR.innerHTML.indexOf('1.4L water') !== -1, 'resupply CTA includes shortfall');

    const hscNoLegs = Object.assign({}, hscResupply, {
      calculate: () => ({ resupply: { totalResupplyPoints: 1, legsNeedingResupply: [] } })
    });
    const { sandbox: snl } = runSandbox({ HydrationScenarioCalculator: hscNoLegs, mission_deployed_at: Date.now() - 3600000 });
    const slotNL = createMockElement('div');
    snl.mountNearbyTrailsWidget(slotNL, {});
    t.assert(slotNL.innerHTML.indexOf('data-wr-cta="resupply"') === -1, 'no resupply CTA when no legs need resupply');

    // PRE-TRIP: the same shortfall stays visible, but as summary text — not as
    // an intake prompt, because there is nothing to log yet.
    const { sandbox: sp, ctx: spCtx } = runSandbox({ HydrationScenarioCalculator: hscResupply });
    const slotP = createMockElement('div');
    sp.mountNearbyTrailsWidget(slotP, {});
    t.assert(slotP.innerHTML.indexOf('data-wr-cta="resupply"') === -1,
      'no resupply prompt before the trip');
    const preTripSummary = summaryHtml(spCtx);
    t.assert(preTripSummary.indexOf('Mountain Store') !== -1
      && preTripSummary.indexOf('1.4 L water') !== -1,
      'the summary — its own module now — still states the resupply stop and its shortfall');
    t.assert(slotP.innerHTML.indexOf('wr-fuel') === -1,
      'and this card no longer draws it (the hydration card hosts it)');
    // NO TAGGED STOP IS NOT "NOT NEEDED" (user report 2026-12-05: this tile said
    // "Not needed" while the hydration card said "Resupply needed — 2.2 L water
    // · carry limit 3 L · 1.5 kg — no restock stops tagged yet"). The shortfall
    // is the fact; the stop is only where it happens. Both surfaces read the
    // same legs and the same sums now.
    const hscUntagged = Object.assign({}, hscResupply, {
      calculate: () => ({
        perPersonWaterRate: 0.5,
        resupply: {
          totalResupplyPoints: 1,
          legsNeedingResupply: [
            { leg: 1, days: 0.6, waterShortfallL: 2.2, foodShortfallKg: 1.5 }
          ]
        },
        scenario: { duration: 10 }
      })
    });
    const { sandbox: su, ctx: suCtx } = runSandbox({ HydrationScenarioCalculator: hscUntagged });
    const slotU = createMockElement('div');
    su.mountNearbyTrailsWidget(slotU, {});
    const fuelU = summaryHtml(suCtx);
    // The tile carries extra classes now (it is a BUTTON when it states a
    // shortfall), so this locates it by its own class rather than by an exact
    // attribute string — and reads to its own closing tag, which is </button>
    // on a pressable tile and </div> on a plain one.
    const tileStart = fuelU.search(/class="wr-fuel-tile wr-fuel-tile--resupply\b/);
    let tileEnd = -1;
    if (tileStart !== -1) {
      const btnEnd = fuelU.indexOf('</button>', tileStart);
      const divEnd = fuelU.indexOf('</div>', tileStart);
      tileEnd = (btnEnd !== -1 && (divEnd === -1 || btnEnd < divEnd)) ? btnEnd : divEnd;
    }
    const tileU = tileStart === -1 ? '' : fuelU.slice(tileStart, tileEnd === -1 ? undefined : tileEnd);
    t.assert(fuelU.indexOf('wr-fuel-grid') !== -1 && tileU !== '',
      'the resupply tile renders (len=' + fuelU.length + ')');
    t.assert(/data-wr-resupply-dialog="1"/.test(tileU),
      'a shortfall tile is a real button: it opens the resupply plan dialog');
    t.assert(tileU.indexOf('Not needed') === -1,
      'a shortfall with no stop tagged is never reported as not needed (tile: ' + tileU + ')');
    t.assert(/Resupply needed/.test(tileU), 'it states that resupply is needed');
    t.assert(tileU.indexOf('2.2 L water') !== -1 && tileU.indexOf('1.50 kg food') !== -1,
      'with the same shortfalls, sums and phrasing the hydration card uses (tile: ' + tileU + ')');
  });

  await tester.group('8b. Resupply tile states the WHOLE bag\u2019s shortfall', (t) => {
    // User question 2026-12-14: the tile said "Resupply · 4.1 L water" while the
    // water orb beside it said "3,0 / 11,9 L". 4.1 was `planAdjust.water` (the
    // DRINKING litres the planner stepped to, 7.1) minus the 3 L carry cap, so
    // the cooking water and the dog's bottle were missing. The whole load needs
    // 11.9 L, the bag holds 3.0 L, so 8.9 L is what the trip gathers.
    const hscWhole = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      readPlanAdjust: () => ({ water: 7.1 }),
      waterCarrySplit: () => ({ needL: 11.9, packL: 3, gatherL: 8.9, capped: true }),
      waterStatement: () => ({ drinkingL: 6.6, cookL: 4.8, petL: 0.5, totalL: 11.9, packL: 3, gatherL: 8.9, capped: true }),
      calculate: () => ({
        perPersonWaterRate: 0.5,
        resupply: {
          totalResupplyPoints: 1,
          waterCarryCapacityL: 3,
          legsNeedingResupply: [
            { leg: 1, days: 1, waterShortfallL: 4.1, foodShortfallKg: 0.69 }
          ]
        },
        scenario: { duration: 10 }
      })
    };
    const { sandbox: sw, ctx: swCtx } = runSandbox({ HydrationScenarioCalculator: hscWhole });
    const slotW = createMockElement('div');
    sw.mountNearbyTrailsWidget(slotW, {});
    const fuelW = summaryHtml(swCtx);
    const tileStart = fuelW.search(/class="wr-fuel-tile wr-fuel-tile--resupply\b/);
    let tileEnd = -1;
    if (tileStart !== -1) {
      const btnEnd = fuelW.indexOf('</button>', tileStart);
      const divEnd = fuelW.indexOf('</div>', tileStart);
      tileEnd = (btnEnd !== -1 && (divEnd === -1 || btnEnd < divEnd)) ? btnEnd : divEnd;
    }
    const tileW = tileStart === -1 ? '' : fuelW.slice(tileStart, tileEnd === -1 ? undefined : tileEnd);
    t.assert(tileW.indexOf('8.9 L water') !== -1,
      'the tile names the whole load\u2019s shortfall (tile: ' + tileW + ')');
    t.assert(tileW.indexOf('4.1 L water') === -1,
      'not the drinking litres minus the cap (tile: ' + tileW + ')');
    t.assert(tileW.indexOf('0.69 kg food') !== -1, 'and the food shortfall beside it');
  });

  // ── Food/water CTAs and nearby POIs ─────────────
  await tester.group('9. Food/water recommendations and nearby POIs', (t) => {
    const hscWithFood = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ perPersonWaterRate: 0.5, foodKg: 0.8, totalWater: 4, scenario: { duration: 10 } })
    };
    const liveAgo2 = Date.now() - (20 * 60 * 1000);
    const { sandbox } = runSandbox({ HydrationScenarioCalculator: hscWithFood, mission_deployed_at: liveAgo2 });
    sandbox.MealLibrary = {
      getSelection: function () { return { f1: 1 }; },
      surfaceTripKey: function () { return 'trip-1'; },
      mealTripKey: function () { return 'trip-1'; },
      listLibrary: function () { return [{ id: 'f1', name: 'Energy bar', grams: 60, slot: 'trail' }]; }
    };
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.058, lon: -3.058, name: 'Mountain Store', type: 'waypt', pointType: 'food' }
    ] });
    t.assert(slot.innerHTML.indexOf('data-wr-cta="food"') !== -1, 'food CTA renders');
    t.assert(slot.innerHTML.indexOf('Energy bar') !== -1, 'food CTA shows next meal');
    t.assert(slot.innerHTML.indexOf('Mountain Store') !== -1, 'nearby POIs show food source');
  });

  // ── Pre-launch / live: simplified widget still renders POIs and CTAs ─
  await tester.group('10. Pre-launch prep summary vs live tracking', (t) => {
    const wp = [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
    ];
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: wp });
    t.assert(slot.innerHTML.includes('Cedar Spring'), 'pre-launch shows tagged POI');
    t.assert(slot.innerHTML.includes('wr-pois'), 'pre-launch shows nearby POIs section');
    t.assert(!slot.innerHTML.includes('wr-intake-btn'), 'simplified widget has no intake buttons');

    const liveAgo4 = Date.now() - (20 * 60 * 1000);
    const { sandbox: sl } = runSandbox({ mission_deployed_at: liveAgo4 });
    const slotL = createMockElement('div');
    sl.mountNearbyTrailsWidget(slotL, { waypoints: wp });
    t.assert(slotL.innerHTML.includes('Cedar Spring'), 'live shows tagged POI');
    t.assert(slotL.innerHTML.includes('wr-pois'), 'live shows nearby POIs section');
  });

  // The saved places near the route (user request 2026-11-26): read through the
  // SAME helper the Saved Routes detail row shows, and listed as ROWS — the old
  // "1 saved place nearby" caption restated the head count and the row beneath
  // it, so it is gone (user request 2026-11-26: "remove duplicated data").
  await tester.group('9b. Saved places near the route come from the shared helper', (t) => {
    const { sandbox } = runSandbox();
    let seen = null;
    sandbox.RouteUiHelpers.routePoisNearby = function (wps) {
      seen = wps;
      return [{ poi: { id: 'p1' }, name: 'Cedar Spring', km: 0.12 }];
    };
    const wps = [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
    ];
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: wps });
    t.assert(Array.isArray(seen) && seen.length === 2,
      'the card asks the shared helper for THIS route\u2019s stops');
    t.assert(slot.innerHTML.indexOf('saved place nearby') === -1,
      'without a caption that restates the count');
    t.assert(slot.innerHTML.indexOf('wr-pois-count') !== -1,
      'the head count is the one place the total is stated');
    const { sandbox: sb2 } = runSandbox();
    sb2.RouteUiHelpers.routePoisNearby = function () { return []; };
    const slot2 = createMockElement('div');
    sb2.mountNearbyTrailsWidget(slot2, { waypoints: wps });
    t.assert(slot2.innerHTML.indexOf('saved place') === -1,
      'nothing near means no line \u2014 not a \"0 saved places\" claim');
  });

  await tester.group('10. New trip renders clean POI state', (t) => {
    const TRIP_A = {
      origin: 'Yosemite', destination: 'Half Dome', startDate: '2026-09-20T08:00', durationDays: 2,
      route: { waypoints: [{ lat: 40, lon: -3, name: 'Trailhead', type: 'origin' }, { lat: 41, lon: -4, name: 'Spring', pointType: 'water' }] }
    };
    const TRIP_B = {
      origin: 'Zermatt', destination: 'Matterhorn', startDate: '2026-10-05T07:00', durationDays: 3,
      route: { waypoints: [{ lat: 45, lon: 7, name: 'Zermatt', type: 'origin' }, { lat: 46, lon: 8, name: 'Hut', pointType: 'shelter' }] }
    };
    const { sandbox } = runSandbox({ mission_deployed_at: Date.now() - (20 * 60 * 1000) });
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_A));
    const slotA = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slotA);
    t.assert(slotA.innerHTML.includes('Spring'), 'trip A shows its POI');

    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify(TRIP_B));
    const slotB = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slotB);
    t.assert(slotB.innerHTML.includes('Hut'), 'trip B shows its own POI');
    t.assert(!slotB.innerHTML.includes('Spring'), 'trip B does not show trip A POI');
  });

  // Pre-trip is a SUMMARY, not a prompt (user request 2026-11-26): the card
  // states what the route carries — water, electrolytes, meal breaks, resupply —
  // and shows the saved places near the line, with no next-water/next-meal CTA.
  await tester.group('10b. Pre-trip fuelling summary and saved places in the POI list', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (s) => s,
      calculate: () => ({
        totalWater: 6.2, electrolytes: 9, foodKg: 2.4, totalCalories: 8400,
        people: [{ meals: [{}, {}, {}, {}] }],
        scenario: { duration: 10 }
      })
    };
    const { sandbox, ctx } = runSandbox({ HydrationScenarioCalculator: hsc });
    sandbox.RouteUiHelpers.routePoisNearby = function () {
      return [{ poi: { id: 'p1', name: 'Cedar Spring', pointType: 'water', lat: 40.01, lon: -3.01 }, name: 'Cedar Spring', km: null }];
    };
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, {
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.1, lon: -3.1, name: 'Village', type: 'waypt' }
      ]
    });
    const cardHtml = slot.innerHTML;
    // THE SUMMARY IS NOT THIS CARD'S ANY MORE (user instruction 2026-12-12:
    // "move here: class=widget hydration-tracker-widget"): the figures below are
    // read from `TripFuelSummary.mjs`, the module that now owns them, out of the
    // same plan fixture. The places stay this card's subject.
    const html = summaryHtml(ctx);
    t.assert(html.indexOf('wr-fuel') !== -1, 'pre-trip renders the fuelling summary');
    t.assert(html.indexOf('9 tabs') !== -1, 'electrolyte tabs come from the plan');
    // ONE FIGURE, ONE PLACE (user report 2026-12-12: "we are showing duplicated
    // info"). The hydration card's hero states the litres, the calories and the
    // mass; these tiles state the SCHEDULE, so they never repeat the hero.
    t.assert(html.indexOf('6.2 L') === -1, 'the water tile does not restate the plan\u2019s litres');
    t.assert(html.indexOf('8400 kcal') === -1, 'and the food tile not the plan\u2019s calories');
    t.assert(html.indexOf('2.4 kg') === -1, 'nor its weight');
    t.assert(/<span class="wr-fuel-val">4<\/span><\/span><span class="wr-fuel-lbl">Meal breaks/.test(html),
      'the meal tile states the plan\u2019s meal breaks as its figure (got '
        + (html.match(/wr-fuel-lbl">[^<]*Meal[^<]*/) || [''])[0] + ')');
    // No route-stop count here any more: the hydration card has no route to
    // count (the module takes `opts.waterStops` for a caller that does), so the
    // water tile states the timeline's drink breaks and never a place count it
    // cannot see.
    t.assert(html.indexOf('1 water stops') === -1,
      'the summary states no route-stop count it cannot see');
    t.assert(cardHtml.indexOf('data-wr-cta=') === -1,
      'no next-water / next-meal CTA before the trip');
    t.assert(cardHtml.indexOf('Cedar Spring') !== -1, 'a saved place near the route is listed');
    t.assert(cardHtml.indexOf('1 saved place nearby') === -1,
      'the saved-places count note is gone \u2014 the head count and the row already state it');
    t.assert(cardHtml.indexOf('wr-saved-chip') !== -1, 'the row still says it is a saved place');
    t.assert(cardHtml.indexOf('wr-fuel') === -1,
      'and this card draws no fuelling summary at all');
  });

  await tester.group('11. CTA shows next water recommendation', (t) => {
    const hsc = {
      tripDraftScenario: (draft) => draft || {},
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ humanWater: 0.4, totalWater: 0.4, scenario: { duration: 2.4 } }),
      deriveHydrationRows: () => ([{ name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, _hydKey: 'water' }]),
    };
    const { sandbox } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
    });
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Boulder', destination: 'Flatiron', startDate: '2026-11-18T13:48', durationDays: 1, activity: 'hike',
    }));
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);
    t.assert(slot.innerHTML.indexOf('data-wr-cta="water"') !== -1, 'water CTA renders');
    t.assert(slot.innerHTML.indexOf('Water Carry 0.4L') !== -1, 'water CTA shows plan recommendation');
  });

  await tester.group('12. CTA logs plan recommendation', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ humanWater: 0.4, totalWater: 0.4 }),
      deriveHydrationRows: () => ([{ name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, _hydKey: 'water' }]),
    };
    const mealLib = {
      surfaceTripKey: () => 'trip:1',
      mealTripKey: () => 'trip:1',
      getSelection: () => ({ oat: 1 }),
      listLibrary: () => ([{ id: 'oat', name: 'Oats & nuts', grams: 120, slot: 'breakfast' }]),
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

    const ctas = slot.querySelectorAll('[data-wr-cta]');
    const waterCta = ctas.find((b) => b.getAttribute('data-wr-cta') === 'water');
    t.assert(!!waterCta, 'water CTA is present');
    if (waterCta) waterCta.trigger('click');

    const dayWater = () => {
      const map = JSON.parse(sandbox.localStorage.getItem('td_water_intake_log') || '{}');
      const keys = Object.keys(map);
      return keys.length ? Number(map[keys[0]].waterL) || 0 : 0;
    };
    // A DOOR, NOT A WRITE (audit 2026-12-03): the drink is logged on the day
    // surface, so this card's press cannot pour a second entry.
    t.assert(dayWater() === 0, 'the water press logs nothing here (got ' + dayWater() + ')');

    const foodCta = slot.querySelectorAll('[data-wr-cta]').find((b) => b.getAttribute('data-wr-cta') === 'food');
    t.assert(!!foodCta, 'food CTA is present');
    if (foodCta) foodCta.trigger('click');
    const d = new Date();
    const isoDay = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const state = JSON.parse(sandbox.localStorage.getItem('td_hnp_consumption_state') || '{}');
    t.assert(!state[isoDay] || state[isoDay]['Oats & nuts'] !== true,
      'and the food press marks no meal eaten — the day surface owns that write');
  });

  // The CTA asked the wrong question (user report 2026-11-22: "it should say
  // the next water recommendation and the time not just water carry 2.7L").
  // The plan row names what the bag CARRIES; the timeline already knows WHEN to
  // drink it, and publishes the next advice through `atTimelineNextIntake`. The
  // card states that row and its clock, and its Log press writes the SAME key
  // the timeline's "Log as taken" writes — one advice, one log.
  await tester.group('13. CTA states the timeline advice and its time', (t) => {
    const at = Date.now() + (34 * 60 * 1000);
    const rows = [{
      at: at, mins: 34, kind: 'water', amountMl: 340,
      label: 'Recommended · Drink 340 ml', key: 'advice-water-1-340',
    }];
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ humanWater: 0.4, totalWater: 0.4 }),
      deriveHydrationRows: () => ([{ name: 'Water Carry 0.4L', item: 'Water Carry', weight: 400, _hydKey: 'water' }]),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atTimelineNextIntake: function () { return rows; },
    });
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      origin: 'Boulder', destination: 'Flatiron', startDate: '2026-11-18T13:48', durationDays: 1, activity: 'hike',
    }));
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);
    const html = slot.innerHTML;
    t.assert(html.indexOf('data-wr-cta-advice=') === -1,
      'the CTA carries no log key of its own');
    t.assert(html.indexOf('Drink 340 ml') !== -1,
      'the CTA states what to drink and how much');
    t.assert(html.indexOf('in 34 min') !== -1, 'and when — the advice clock');
    // A DOOR, NOT A WRITE (audit 2026-12-03): the drink is logged on the day
    // surface — the hydration card and the on-trail dialog — so this card only
    // states what is coming up.
    t.assert(/data-wr-cta-open="water"/.test(html), 'the press is a door into the day log');

    const waterCta = slot.querySelectorAll('[data-wr-cta]')
      .find((b) => b.getAttribute('data-wr-cta') === 'water');
    t.assert(!!waterCta, 'water CTA is present');
    if (waterCta) waterCta.trigger('click');
    const state = JSON.parse(sandbox.localStorage.getItem('td_hnp_consumption_state') || '{}');
    const ticked = Object.keys(state).some((d) => state[d] && state[d]['advice-water-1-340'] === true);
    t.assert(!ticked, 'the press does not tick the timeline row itself');
    const map = JSON.parse(sandbox.localStorage.getItem('td_water_intake_log') || '{}');
    t.assert(Object.keys(map).length === 0, 'and pours nothing into the day log');
  });

  // The FOOD tile read "—" beside a live next-meal CTA (user report 2026-11-26):
  // the plan states no per-person meal list, and the tile only ever looked at
  // that list. The route's own food places and the timeline's next food advice
  // are stops too, so the tile must agree with the CTA that one is coming.
  await tester.group('14. Food tile states the stops instead of a dash', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 0.2, electrolytes: 1, foodKg: 0.06, people: [] }),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atTimelineNextIntake: function () {
        return [{
          at: Date.now() + (57 * 60 * 1000), mins: 57, kind: 'food', amountMl: 0,
          label: 'Eat Trail mix', key: 'advice-food-1-0',
        }];
      },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Village store', type: 'waypt', pointType: 'food' },
    ] });
    const html = summaryHtml(ctx);
    // Anchor on the MARKUP (the bare class names also occur in the stylesheet).
    const start = html.indexOf('class="wr-fuel-tile wr-fuel-tile--food"');
    // END AT THE NEXT TILE: the slice used to run to the resupply tile, so the
    // salt and water tiles' own figures were read as this one's.
    const end = html.indexOf('class="wr-fuel-tile wr-fuel-tile--salt"', start);
    const tile = start === -1 ? '' : html.slice(start, end === -1 ? undefined : end);
    t.assert(html.indexOf('wr-fuel-grid') !== -1,
      'the fuel summary grid renders (grid=' + html.indexOf('wr-fuel-grid') + ' len=' + html.length + ')');
    t.assert(tile.indexOf('\u2014') === -1, 'the food tile states a count, not a dash, beside the next-meal CTA (tile: ' + tile + ')');
    t.assert(/<span class="wr-fuel-val">1<\/span>/.test(tile) && /Meal breaks/.test(tile),
      '...counting the food stop the route carries (tile: ' + tile + ')');
  });

  // Before departing there is nothing due to be eaten or drunk, so the next-water
  // / next-food CTAs must not be offered (user report 2026-11-26). The trip is
  // 'pre-deploy' in ActiveTripView's state machine, and a deploy stamp left by an
  // earlier trip used to make the card think the walk had begun.
  await tester.group('15. No next-intake CTAs before departure', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 0.2, electrolytes: 1, foodKg: 0.06, people: [] }),
    };
    // Stubs ride the sandbox's own globals table, not a `window.X =` write
    // (window-namespace gate).
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atDeriveTripState: function () { return 'pre-deploy'; },
      atTimelineNextIntake: function () {
        return [
          { at: Date.now() + (57 * 60 * 1000), mins: 57, kind: 'water', amountMl: 80, label: 'Drink 80 ml', key: 'advice-water-1-80' },
          { at: Date.now() + (57 * 60 * 1000), mins: 57, kind: 'food', amountMl: 0, label: 'Eat', key: 'advice-food-1-0' },
        ];
      },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Village store', type: 'waypt', pointType: 'food' },
    ] });
    const html = slot.innerHTML;
    t.assert(html.indexOf('data-wr-cta="water"') === -1, 'no next-water CTA before departure');
    t.assert(html.indexOf('data-wr-cta="food"') === -1, 'no next-food CTA before departure');
    const fuel = summaryHtml(ctx);
    t.assert(fuel.indexOf('wr-fuel-grid') !== -1, 'the summary itself stays (water to carry, food stops, resupply)');
    t.assert(fuel.indexOf('Antes de salir') !== -1 || fuel.indexOf('Before you leave') !== -1
      || fuel.indexOf('widget.nearbyTrails.fuelBeforeLeave') !== -1,
      '...labelled as the pre-departure summary');
    t.assert(html.indexOf('wr-fuel') === -1,
      'and the Nearby card no longer draws it (user instruction 2026-12-12: it moved to the hydration card)');
  });

  // User report 2026-12-02: on a STARTED trip the summary still said "Before you
  // leave" — the sub was a literal, so nothing could change it. It now reads the
  // same pre-departure seam the CTAs use.
  await tester.group('15b. The summary says which summary it is', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 0.2, electrolytes: 1, foodKg: 0.06, people: [] }),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atDeriveTripState: function () { return 'active'; },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Village store', type: 'waypt', pointType: 'food' },
    ] });
    const html = summaryHtml(ctx);
    t.assert(html.indexOf('class="wr-fuel-sub"') !== -1,
      'the sub is its own node beside the title');
    t.assert(/wr-fuel-sub"[^>]*>(On the trail|En ruta)</.test(html),
      'a started trip states the summary is the one in hand (got '
        + (html.match(/wr-fuel-sub"[^>]*>[^<]*/) || [''])[0] + ')');
    t.assert(/wr-fuel-sub"[^>]*>(Before you leave|Antes de salir)</.test(html) === false,
      'and it no longer claims the walk has not begun');
  });

  // The card read only the draft's INLINE waypoints, so a trip whose route is a
  // saved route (`draft.routeId`, which the map draws) looked empty to it (user
  // request 2026-11-26: "follow the route drawn on the map, not only the deployed
  // trip draft"). It now asks the one resolver every other route surface uses.
  await tester.group('16. Route comes from the shared active-route resolver', (t) => {
    const { sandbox } = runSandbox();
    let asked = 0;
    sandbox.window.RouteUiHelpers.readActiveRouteWaypoints = function () {
      asked++;
      // Both placed points arrive with the saved route's `lng` spelling, which
      // the card normalises to `lon` (otherwise the source is silently dropped).
      return [
        { lat: 40.0, lng: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.036, lng: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' },
        { lat: 40.07, lng: -3.07, name: 'Rock tank', type: 'waypt', pointType: 'water' },
      ];
    };
    sandbox.localStorage.setItem('td_shell_designer_draft', JSON.stringify({
      routeId: 'saved-1', origin: 'Boulder', destination: 'Flatiron',
    }));
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);
    const html = slot.innerHTML;
    t.assert(asked > 0, 'the card asks readActiveRouteWaypoints for the trip\u2019s route');
    t.assert(html.indexOf('Cedar Spring') !== -1,
      '...and lists the places on a route the draft only references by id');
    const readM = html.match(/class="wr-pois-count"[^>]*>(\d+)</);
    t.assert(!!readM && Number(readM[1]) === 2,
      '...including every placed point (both counted) read despite the saved route spelling lon as lng — got ' + (readM && readM[1]));
  });

  // The summary must state the SAME break counts the briefing timeline lists
  // (user request 2026-11-26: "mention how many breaks … it always needs to be
  // in synched with the timeline"): two drink rows and two meal rows there mean
  // two here.
  await tester.group('17. Break counts come from the timeline', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 0.2, electrolytes: 1, foodKg: 0.06, totalCalories: 210, people: [] }),
    };
    let asked = 0;
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      atTimelineIntakeCounts: function () {
        asked++;
        return { water: 2, food: 2, electrolyte: 1, total: 5 };
      },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' },
    ] });
    const html = summaryHtml(ctx);
    t.assert(asked > 0, 'the card asks the timeline for its intake rows');
    const waterStart = html.indexOf('class="wr-fuel-tile wr-fuel-tile--water"');
    const waterTile = html.slice(waterStart, html.indexOf('wr-fuel-tile--salt', waterStart));
    t.assert(/<span class="wr-fuel-val">2<\/span>/.test(waterTile) && /Drink breaks/.test(waterTile),
      'the water tile states the 2 drink breaks as its figure (got ' + waterTile + ')');
    const foodStart = html.indexOf('class="wr-fuel-tile wr-fuel-tile--food"');
    const foodTile = html.slice(foodStart, html.indexOf('wr-fuel-tile--resupply', foodStart));
    t.assert(/<span class="wr-fuel-val">2<\/span>/.test(foodTile) && /Meal breaks/.test(foodTile),
      'the food tile states the 2 meal breaks as its figure (got ' + foodTile + ')');
    t.assert(/kcal/.test(foodTile) === false,
      'and no calories, because the hydration card\u2019s fuel stat states them (got ' + foodTile + ')');
  });

  // On the trail the summary must say what the day has actually taken, not only
  // what it planned (user request 2026-12-04: "if on trail we need to mention
  // also how many are consumed and left").
  await tester.group('17b. On trail the tiles state what is eaten and left', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 1.2, electrolytes: 2, foodKg: 1.5, totalCalories: 1475, people: [] }),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atDeriveTripState: function () { return 'active'; },
      JournalService: {
        readIntake: () => ([
          { kind: 'water', amountMl: 800 },
          { kind: 'food', units: 1, label: 'Electrolyte Tabs x2' },
        ]),
        readIntakeFoodGrams: () => 120,
      },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' },
    ] });
    const html = summaryHtml(ctx);
    // Slice on the MARKUP class, not the class name: the widget's own CSS names
    // every tile, so a bare `indexOf('wr-fuel-tile--food')` lands in the styles.
    const at = (cls) => html.indexOf('class="wr-fuel-tile wr-fuel-tile--' + cls + '"');
    const waterTile = html.slice(at('water'), at('resupply'));
    const foodTile = html.slice(at('food'), at('salt'));
    const saltTile = html.slice(at('salt'), at('water'));
    // …AND WHAT IS LEFT IS THE FIGURE (user request 2026-12-08: "if ON trail mode.
    // we need to make easier to read what it is left for water and food and
    // electrolites"). The remainder leads, the caption says "left", and the plan
    // total moves to the small line as the context the remainder is measured
    // against.
    t.assert(/<span class="wr-fuel-val">0\.4 L<\/span>/.test(waterTile),
      'the water tile leads with the litres left (got ' + waterTile + ')');
    t.assert(/<span class="wr-fuel-lbl">Water left/.test(waterTile)
      && /0\.8 L drunk \u00b7 1\.2 L in plan/.test(waterTile),
      'and says left in words, with the plan total beneath it (got ' + waterTile + ')');
    t.assert(/<span class="wr-fuel-val">1380 g<\/span>/.test(foodTile)
      && /<span class="wr-fuel-lbl">Food left/.test(foodTile)
      && /120 g eaten \u00b7 1500 g in plan/.test(foodTile),
      'the food tile leads with the grams left and keeps the eaten figure (got ' + foodTile + ')');
    t.assert(/<span class="wr-fuel-val">1<\/span>/.test(saltTile)
      && /<span class="wr-fuel-lbl">Electrolytes left/.test(saltTile)
      && /1 taken \u00b7 2 in plan/.test(saltTile),
      'and the salt tile leads with the tabs left (got ' + saltTile + ')');
    // WHAT MOVED, IN THE CORNER (user request 2026-12-08: "show a top right coner
    // badge for when we add water (resupply) or we consume it (red and
    // negative)"). Drinking is a negative: the badge is red and says so.
    t.assert(/class="wr-fuel-badge wr-fuel-badge--out"/.test(waterTile)
      && /\u22120\.8 L/.test(waterTile),
      'a drank-only day badges the water tile red and negative (got ' + waterTile + ')');
    t.assert(!/wr-fuel-badge/.test(foodTile) && !/wr-fuel-badge/.test(saltTile),
      'and only the water tile carries one');
  });

  // "3L in plan is incorrect, here it would be 4.9" (user report 2026-12-14).
  // The line under the remainder says "in plan", so it must state the PLAN. It
  // stated the carry cap, because the stepped bag was written into `needL`.
  await tester.group('17b2. The water tile quotes the plan, not the bag', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 3, electrolytes: 5, foodKg: 0.5, totalCalories: 900, people: [] }),
      // The whole load needs 4.9 L; the carry cap allows 3 L, so 1.9 L comes off
      // the way.
      waterCarrySplit: () => ({ needL: 4.9, packL: 3, gatherL: 1.9, capped: true }),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atDeriveTripState: function () { return 'active'; },
      JournalService: {
        readIntake: () => ([{ kind: 'water', amountMl: 500 }]),
        readIntakeFoodGrams: () => 0,
      },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, {});
    const html = summaryHtml(ctx);
    const start = html.indexOf('class="wr-fuel-tile wr-fuel-tile--water"');
    const waterTile = html.slice(start, html.indexOf('wr-fuel-tile--resupply', start));
    t.assert(/<span class="wr-fuel-val">2\.5 L<\/span>/.test(waterTile),
      'the remainder is measured against the bag (got ' + waterTile + ')');
    t.assert(/0\.5 L drunk \u00b7 4\.9 L in plan/.test(waterTile),
      'and the line under it quotes the plan\u2019s need (got ' + waterTile + ')');
    t.assert(!/3 L in plan/.test(waterTile),
      'never the carry cap dressed as the plan (got ' + waterTile + ')');
  });

  // …AND A REFILL IS NOT A DRINK (user request 2026-12-08). The on-trail dialog
  // writes a fountain into the same water log as a bottle, under its own label;
  // the tile summed both, so found water read as drunk water and the remainder
  // came up short by it. The badge states the day's net movement, green when the
  // pack ends up holding more than it started with.
  await tester.group('17d. A refill is water added, not water drunk', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 1.2, electrolytes: 2, foodKg: 1.5, totalCalories: 1475, people: [] }),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atDeriveTripState: function () { return 'active'; },
      JournalService: {
        readIntake: () => ([
          { kind: 'water', amountMl: 800 },
          { kind: 'water', amountMl: 500, source: 'onTrail', label: 'Water refill' },
        ]),
        readIntakeFoodGrams: () => 0,
      },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    ] });
    const html = summaryHtml(ctx);
    const waterTile = html.slice(html.indexOf('class="wr-fuel-tile wr-fuel-tile--water"'),
      html.indexOf('class="wr-fuel-tile wr-fuel-tile--resupply"'));
    t.assert(/0\.8 L drunk/.test(waterTile),
      'the drunk figure is the sips only, not the fountain (got ' + waterTile + ')');
    // The badge is the day's NET movement: 0.5 L found, 0.8 L drunk, 0.3 L down.
    t.assert(/class="wr-fuel-badge wr-fuel-badge--out"/.test(waterTile)
      && /\u22120\.3 L/.test(waterTile),
      'and the badge states the net the pack is down (got ' + waterTile + ')');
    // 1.2 L planned − 0.8 L drunk = 0.4 L left: a refill is in the pack, not in
    // the plan, so it must not move the remainder either.
    t.assert(/<span class="wr-fuel-val">0\.4 L<\/span>/.test(waterTile),
      'the remainder still counts only what the plan carried and what was drunk (got ' + waterTile + ')');

    // …and a day that ONLY found water is green and positive.
    const gain = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atDeriveTripState: function () { return 'active'; },
      JournalService: {
        readIntake: () => ([
          { kind: 'water', amountMl: 500, source: 'onTrail', label: 'Water refill' },
        ]),
        readIntakeFoodGrams: () => 0,
      },
    });
    const gainSlot = createMockElement('div');
    gain.sandbox.mountNearbyTrailsWidget(gainSlot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    ] });
    const gainHtml = summaryHtml(gain.ctx);
    const gainTile = gainHtml.slice(gainHtml.indexOf('class="wr-fuel-tile wr-fuel-tile--water"'),
      gainHtml.indexOf('class="wr-fuel-tile wr-fuel-tile--resupply"'));
    t.assert(/class="wr-fuel-badge wr-fuel-badge--in"/.test(gainTile)
      && /\+0\.5 L/.test(gainTile),
      'a refill-only day badges the tile green and positive (got ' + gainTile + ')');
    t.assert(/0 L drunk/.test(gainTile),
      'and the fountain is not counted as a drink (got ' + gainTile + ')');
  });

  // …and before departure it says nothing, because nothing has been consumed.
  await tester.group('17c. Before departure the tiles state no consumed pair', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      calculate: () => ({ totalWater: 1.2, electrolytes: 2, foodKg: 1.5, totalCalories: 1475, people: [] }),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      JournalService: {
        readIntake: () => ([]),
        readIntakeFoodGrams: () => 0,
      },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    ] });
    const html = summaryHtml(ctx);
    t.assert(html.indexOf('class="wr-fuel-prog"') === -1,
      'no consumed line before the walk begins (got '
        + (html.match(/class="wr-fuel-prog">[^<]*/) || [''])[0] + ')');
  });

  // THE DRAFT'S KEY IS THE SEAM'S, NOT A LITERAL (user report 2026-11-26: "I'm
  // not able to see POIS even if I do have POIS around that area" — the map drew
  // the route while the card said it had no points). The sibling widgets resolve
  // the deployed-draft key through window.__tdDesignerDraftKey / AT_DRAFT_KEY;
  // this card read the legacy literal, so any session whose key differed left it
  // with no waypoints at all.
  // THE TILE STATES THE PLAN THE PLANNER STEPPED (user report 2026-12-13: this
  // tile said "1.1 L · Water left · 2 drink breaks" while the on-trail dialog
  // beside it said "5.2 / 5.2 L" for one trip). `waterCarrySplit` prices the
  // DRAFT; the litres the person stepped to live in the plan adjust, and the
  // planner's own seam reads them. The tile now asks it, so one bottle is
  // stated twice, not two bottles.
  await tester.group('17e. The water tile states the carry the planner stepped', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (sc) => sc,
      tripPlanResult: () => ({ totalWater: 1.1, humanWater: 1.1, electrolytes: 0, foodKg: 0, totalCalories: 0 }),
      calculate: () => ({ totalWater: 1.1, electrolytes: 0, foodKg: 0, totalCalories: 0, people: [] }),
      waterCarrySplit: () => ({ needL: 1.1, packL: 1.1, gatherL: 0, capped: false }),
    };
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      mission_deployed_at: Date.now() - (30 * 60 * 1000),
      atDeriveTripState: function () { return 'active'; },
      JournalService: { readIntake: () => [], readIntakeFoodGrams: () => 0 },
      // The planner steps the bag to 5.2 L: the split above still prices the
      // draft's 1.1 L, which is the disagreement the tile reported.
      HydrationAndNutritionTrackerPanel: { planWaterCarryL: () => 5.2 },
    });
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
    ] });
    const html = summaryHtml(ctx);
    const start = html.indexOf('class="wr-fuel-tile wr-fuel-tile--water"');
    const waterTile = start === -1 ? '' : html.slice(start, html.indexOf('wr-fuel-tile--resupply', start));
    t.assert(/<span class="wr-fuel-val">5\.2 L<\/span>/.test(waterTile),
      'the tile leads with the stepped carry, not the draft estimate (got ' + waterTile + ')');
    // …and its HEADLINE never quotes the replaced figure. The caption under it
    // says "in plan", so it states the plan\u2019s need — which this stub prices
    // at 1.1 L — instead of dressing the stepped bag as the plan (user report
    // 2026-12-14: "3L in plan is incorrect").
    const headline = waterTile.slice(0, waterTile.indexOf('wr-fuel-prog'));
    t.assert(!/1\.1 L/.test(headline),
      'and never the figure the step replaced');
    t.assert(/1\.1 L in plan/.test(waterTile),
      'while the caption quotes the plan\u2019s need (got ' + waterTile + ')');
  });

  await tester.group('18. Reads the deployed draft through the draft-key seam', (t) => {
    const { sandbox } = runSandbox({ __tdDesignerDraftKey: 'td_designer_draft_v2' });
    sandbox.localStorage.setItem('td_designer_draft_v2', JSON.stringify({
      origin: 'Boulder', destination: 'Flatiron', startDate: '2026-11-18T13:48', durationDays: 1, activity: 'hike',
      waypoints: [
        { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
        { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
      ]
    }));
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot);
    const html = slot.innerHTML;
    t.assert(html.indexOf('Cedar Spring') !== -1,
      'a POI on the seam-keyed draft is listed');
    t.assert(html.indexOf('No points of interest') === -1,
      'and the card does not claim the route has none');
  });

  // POINT TYPES RESOLVE WHEN THE CARD ASKS, NOT WHEN THIS FILE LOADED (same user
  // report): RouteUiHelpers is published by a sibling module, and a widget
  // evaluated before it saw an empty POINT_TYPES — which emptied the category map
  // for the rest of the session, so every tagged stop was filtered out.
  await tester.group('19. Point-type categories resolve at use, not at load', (t) => {
    const { sandbox } = runSandbox({ RouteUiHelpers: undefined });
    t.assert(typeof sandbox.RouteUiHelpers === 'undefined', 'no RouteUiHelpers at load');
    sandbox.RouteUiHelpers = {
      POINT_TYPES: [{ key: 'water', icon: '\uD83D\uDCA7', labelKey: 'panel.map.pointTypeWater' }],
      migratePointType: (k) => k
    };
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.036, lon: -3.036, name: 'Cedar Spring', type: 'waypt', pointType: 'water' }
    ] });
    t.assert(slot.innerHTML.indexOf('Cedar Spring') !== -1,
      'a tagged stop is listed once the point types are available');
  });

  // A PLACE A FEW HUNDRED METRES OFF THE LINE IS STILL VISIBLE ON THE MAP, so the
  // card falls back to the nearest saved places inside a STATED radius instead of
  // reporting an empty route (user report 2026-11-26). The shared 300 m rule is
  // not widened — the fallback names its own radius.
  await tester.group('20. Off-line saved places fall back to a stated radius', (t) => {
    const { sandbox } = runSandbox({});
    let wideAsked = 0;
    sandbox.RouteUiHelpers.routePoisNearby = function (wps, maxKm) {
      if (maxKm == null) return [];
      wideAsked++;
      return [{ poi: { id: 'p2', name: 'Hill spring', pointType: 'water', lat: 40.02, lon: -3.02 }, routeKm: 2.4 }];
    };
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Village', type: 'waypt' }
    ] });
    const html = slot.innerHTML;
    t.assert(wideAsked > 0, 'the card asks for a wider radius when nothing is on the line');
    t.assert(html.indexOf('Hill spring') !== -1, 'and lists the saved place it finds');
    t.assert(html.indexOf('up to 15 km away') !== -1, 'stating the radius it used');
    t.assert(html.indexOf('2.4 km from the route') !== -1,
      'and how far the place sits from the route, not an along-route badge');
    t.assert(html.indexOf('No points of interest') === -1,
      'never claims the route has none while listing a place');
  });

  // THE ROW STATES ITS DISTANCE FROM THE BASE, opens the map on the POI, and the
  // salt tile states how many doses the route plans (user request 2026-11-26).
  await tester.group('21. Base distance, map tap and electrolyte doses', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (s) => s,
      calculate: () => ({ totalWater: 1.2, electrolytes: 1, foodKg: 0.1, people: [] })
    };
    const mapCalls = [];
    const { sandbox, ctx } = runSandbox({
      HydrationScenarioCalculator: hsc,
      globalShowPanel: function (id, panelProps) { mapCalls.push({ id: id, props: panelProps }); return true; },
      atTimelineIntakeCounts: function () { return { water: 2, food: 1, electrolyte: 3, total: 6 }; }
    });
    sandbox.RouteUiHelpers.routePoisNearby = function () {
      return [{ poi: { id: 'p1', name: 'Cedar Spring', pointType: 'water', lat: 40.05, lon: -3.05 }, routeKm: 0.1 }];
    };
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Home', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'Village', type: 'waypt' }
    ] });
    const html = slot.innerHTML;
    t.assert(/[\d.,]+ km from base/.test(html),
      'the POI row states its distance from the home base');
    t.assert(html.indexOf('near route') === -1,
      'the value-less near-route chip is replaced by that distance');
    // THE SALT DOSES MOVED WITH THE BLOCK (user instruction 2026-12-12): the tile
    // is `TripFuelSummary`'s now, so it is read from there — with the plane's own
    // timeline counts, the same fixture.
    t.assert(/Electrolytes[^<]*\u00b7 3 doses/.test(summaryHtml(ctx)),
      'the salt tile states how many electrolyte doses the route plans');
    t.assert(html.indexOf('wr-fuel') === -1,
      'and this card draws no fuelling tiles at all');
    t.assert(/data-wr-poi-lat="40.05"/.test(html) && /role="button"/.test(html),
      'the row is a map control (coordinates + button semantics)');
    const rows = slot.querySelectorAll('[data-wr-poi-lat]');
    t.assert(rows.length === 1, 'one POI row parsed from the markup (got ' + rows.length + ')');
    if (rows.length) slot.trigger('click', { target: rows[0], stopPropagation: function () {} });
    t.assert(mapCalls.length === 1 && mapCalls[0].id === 'map',
      'tapping the row opens the map panel');
    const props = (mapCalls[0] && mapCalls[0].props) || {};
    // The place rides `focusPois`, never `waypoints`: it is already a row in the
    // panel's own list, and seeding it as a stop listed it twice (user report
    // 2026-11-26). The base stays the one stop, so the frame is user + place.
    const wps = props.waypoints || [];
    t.assert(wps.length === 1 && wps[0].lat === 40.0,
      'the home base is the only stop it seeds (got ' + wps.length + ')');
    const focus = props.focusPois || [];
    t.assert(focus.length === 1 && focus[0].lat === 40.05,
      'and the place is framed, so the map fits exactly that pair');
    t.assert(props.readOnly === true,
      'in read-only mode (the card is a preview, not an edit)');
  });

  // THE SAME DESTINATION AS THE ROUTE PANEL'S PLACE ROWS (user request
  // 2026-11-27): with a deployed route, a place opens the canonical read-only
  // route map pointed at that place — not a base+place map, which was a second
  // map for the same press.
  await tester.group('21b. With a route, a place row opens the canonical route map', (t) => {
    const hsc = {
      tripDraftScenario: () => ({}),
      readTripDraftScenario: () => ({}),
      normalizeScenario: (s) => s,
      calculate: () => ({ totalWater: 1.2, electrolytes: 1, foodKg: 0.1, people: [] })
    };
    const mapCalls = [];
    const { sandbox } = runSandbox({
      HydrationScenarioCalculator: hsc,
      globalShowPanel: function (id, panelProps) { mapCalls.push({ id: id, props: panelProps }); return true; },
      atTimelineIntakeCounts: function () { return { water: 2, food: 1, electrolyte: 3, total: 6 }; }
    });
    const routeCalls = [];
    sandbox.globalGetActiveTripRoute = function () {
      return { waypoints: [{ lat: 40.0, lon: -3.0, name: 'Trailhead' }, { lat: 40.1, lon: -3.1, name: 'End' }] };
    };
    sandbox.globalOpenActiveTripMap = function (opts) { routeCalls.push(opts || {}); };
    sandbox.RouteUiHelpers.routePoisNearby = function () {
      return [{ poi: { id: 'p1', name: 'Cedar Spring', pointType: 'water', lat: 40.05, lon: -3.05 }, routeKm: 0.1 }];
    };
    const slot = createMockElement('div');
    sandbox.mountNearbyTrailsWidget(slot, { waypoints: [
      { lat: 40.0, lon: -3.0, name: 'Trailhead', type: 'origin' },
      { lat: 40.1, lon: -3.1, name: 'End', type: 'dest' }
    ] });
    const rows = slot.querySelectorAll('[data-wr-poi-lat]');
    if (rows.length) slot.trigger('click', { target: rows[0], stopPropagation: function () {} });
    t.assert(routeCalls.length === 1,
      'the row opens the active trip route map (got ' + routeCalls.length + ' calls)');
    const focus = (routeCalls[0] && routeCalls[0].focusPois) || [];
    t.assert(focus.length === 1 && focus[0].lat === 40.05,
      'framed on the place that was pressed');
    t.assert(mapCalls.length === 0,
      'and not the base+place map it used to mount');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
