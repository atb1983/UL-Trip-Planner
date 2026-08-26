/**
 * TripDialerFullWidget.tests.js — Mission Navigator full inspector tests.
 *
 * Coverage (8 groups):
 *   1. Source check — no ESM, window-attached.
 *   2. Mount renders the inspector chrome + prep-phase pillars + badge pct
 *      (0/5 without contact, 20% once the Crew & SOS pillar is green).
 *   3. Undone pillars are real <button>s that drill into the resolving
 *      surface (spec §11) — no dead checkboxes.
 *   4. Plugin-disabled pillars render as n/a rows (no button, no credit).
 *   5. Start-date-passed route pillar carries the update-it-now desc.
 *   6. Phase detection via mission flags (wrap → dead-weight review).
 *   7. Active phase: Trailhead Departure is informational; remaining stops
 *      are actionable navigate rows driven by the real draft chain.
 *   8. Restore button clears dismissed suggestions and re-renders.
 *
 * Run:    node src/views/widgets/TripDialerFullWidget.tests.js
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
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'TripDialerFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'at-insp-trip-dialer',
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    _classesByFingerprint: {},
    _actNodes: [],
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._innerHTML = String(v); this._textByFingerprint = {}; this._classesByFingerprint = {};
      // Re-scan for actionable pillar rows each render.
      this._actNodes = [];
      const re = /data-tp-full-act="([^"]+)"/g;
      let m;
      while ((m = re.exec(this._innerHTML)) !== null) {
        this._actNodes.push(this._mkActNode(m[1]));
      }
    },
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    querySelector(selector) {
      // The badge element carries BOTH the class and the data-bind — resolve
      // the class selector to the same backing node so classList assertions
      // share the widget's classList.add calls.
      if (selector === '.tp-full-badge') {
        const fp = 'data-bind="at-insp-trip-dialer-badge"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const idMatch = /^#([a-z0-9-]+)$/i.exec(selector);
      if (idMatch) {
        const fp = 'id="' + idMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      const attrMatch = /^\[data-bind="([^"]+)"\]$/i.exec(selector);
      if (attrMatch) {
        const fp = 'data-bind="' + attrMatch[1] + '"';
        if (this._innerHTML.indexOf(fp) === -1) return null;
        return this._mkNode(fp);
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.tp-full-item-act') return this._actNodes.slice();
      return [];
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _fingerprint: fp,
        _clickHandlers: self._clickHandlers,
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        // The full widget writes the section HTML onto #at-insp-trip-dialer-body;
        // fold it into the slot string so string assertions see the content
        // AND re-trigger the act-row scan (assign through the accessor).
        set innerHTML(v) { self.innerHTML = self._innerHTML + String(v); },
        get innerHTML() { return ''; },
        addEventListener(type, fn) {
          if (!self._clickHandlers[type]) self._clickHandlers[type] = [];
          self._clickHandlers[type].push(fn);
        },
        classList: {
          add: function (name) { (self._classesByFingerprint[fp] = self._classesByFingerprint[fp] || new Set()).add(name); },
          remove: function (name) { if (self._classesByFingerprint[fp]) self._classesByFingerprint[fp].delete(name); },
          contains: function (name) { return !!(self._classesByFingerprint[fp] && self._classesByFingerprint[fp].has(name)); },
        },
        style: {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
      };
      return node;
    },
    _mkActNode(act) {
      const self = this;
      const node = this._mkNode('data-tp-full-act="' + act + '"');
      node.getAttribute = function (name) { return name === 'data-tp-full-act' ? act : null; };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const locale = opts.locale || 'en';
  const i18n = (opts.overrides && opts.overrides.i18nDict) || {};
  const localStorageMock = (opts.overrides && opts.overrides.localStorage) || {
    getItem() { return null; }, setItem() {}, removeItem() {},
  };
  const win = {
    localStorage: localStorageMock,
    i18nDict: i18n,
    navigator: { language: locale + '-XX' },
    console: console,
  };
  if (opts.overrides && opts.overrides.window) {
    Object.assign(win, opts.overrides.window);
  }
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

// Fires every click handler captured by the mock (ordered) with a fake event.
function fireClicks(slot) {
  const fns = (slot._clickHandlers.click || []).slice();
  fns.forEach(function (fn) { fn({ stopPropagation: function () {} }); });
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripDialerFullWidget.mjs: static source check (no ESM, window-attached)', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc),
      'TripDialerFullWidget.mjs has NO `import ...;` statements');
    t.assert(/window\.mountTripDialerFull\s*=/.test(mjsSrc),
      'mount function attached to window.mountTripDialerFull');
    t.assert(/window\.unmountTripDialerFull\s*=/.test(mjsSrc),
      'unmount function attached to window.unmountTripDialerFull');
    t.assert(/WidgetRegistry\.register\('TripDialerFull'/.test(mjsSrc),
      'TripDialerFull registered in the WidgetRegistry');
  });

  await tester.group('mount renders inspector chrome + prep radar pillars + badge pct', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('at-insp-trip-dialer'),
      'inspector panel chrome mounted');
    t.assert(slot._innerHTML.includes('data-panel-name="trip-dialer"'),
      'inspector panel exposes the AT inline-panel contract name');
    t.assert(slot._innerHTML.includes('Go / No-Go Radar'),
      'prep phase shows the pre-trail radar section head');
    t.assert(slot._innerHTML.includes('Mission Navigator &amp; Readiness'),
      'title renders with escaped ampersand');
    // Prep with no data and NO emergency contact: the Crew & SOS pillar is
    // data-driven (never a fabricated green check) → 0/5 applicable done.
    var badge = slot.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badge && badge.textContent === '0% Ready',
      'badge shows 0% Ready (0/5 applicable pillars done without an emergency contact)');

    // With an emergency contact configured, the Crew & SOS pillar is green.
    const lsMockContact = {
      _store: { td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sbC = buildSandbox({ overrides: { localStorage: lsMockContact } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, {});
    const badgeC = slotC.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badgeC && badgeC.textContent === '20% Ready',
      'badge shows 20% Ready (crew green, route/weather/gear/pitch pending)');
    t.assert(slotC._innerHTML.includes('satellite emergency check ready'),
      'crew desc reflects the configured emergency contact');
  });

  await tester.group('undone pillars are actionable buttons that drill into the resolving surface', (t) => {
    const lsMock = {
      _store: {
        td_user_profile: JSON.stringify({ emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
        td_gear_checklist: JSON.stringify({ tent: false, stove: true }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const opened = [];
    const sb = buildSandbox({
      overrides: {
        localStorage: lsMock,
        window: { globalOpenWidgetFullPanel: function (name) { opened.push(name); } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});

    // Crew is done (static row, no button); gear is undone (button with Fix aria).
    t.assert(!/data-tp-full-act="crew"/.test(slot._innerHTML),
      'done pillar (crew) renders static — no drill-down button');
    t.assert(/data-tp-full-act="gear"/.test(slot._innerHTML),
      'undone pillar (gear) renders as a real drill-down button');
    t.assert(/aria-label="Fix: /.test(slot._innerHTML),
      'drill-down buttons carry the Fix: {title} accessible label');

    const acts = slot._actNodes.map(function (n) { return n.getAttribute('data-tp-full-act'); });
    t.assert(acts.includes('route') && acts.includes('weather') && acts.includes('gear') &&
      acts.includes('pitch'),
      'all undone data pillars are actionable (route/weather/gear/pitch)');
    fireClicks(slot);
    t.assert(opened.includes('GearPack'),
      'clicking the gear pillar opens the GearPack full panel');
  });

  await tester.group('crew pillar desc reflects the real crew composition (humans + pets)', (t) => {
    const mkLs = (extra) => {
      const store = Object.assign({ td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }) }, extra || {});
      return {
        _store: store,
        getItem(k) { return this._store[k] || null; },
        setItem(k, v) { this._store[k] = String(v); },
        removeItem(k) { delete this._store[k]; },
      };
    };

    // (a) 2 humans + 1 pet → the pillar names both.
    const sbA = buildSandbox({ overrides: { localStorage: mkLs({
      crew_explorers_list: JSON.stringify([{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }]),
      crew_partners_list: JSON.stringify([{ name: 'Koda', type: 'partner', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, {});
    t.assert(slotA._innerHTML.indexOf('Crew of 2 · 1 pet · emergency contact ready.') !== -1,
      'crew of 2 + 1 pet: pillar desc names both (Crew of 2 · 1 pet · emergency contact ready.)');

    // (b) 2 humans, no pets → crew-of-N desc.
    const sbB = buildSandbox({ overrides: { localStorage: mkLs({
      crew_explorers_list: JSON.stringify([{ name: 'Alex', type: 'explorer', isActive: true }, { name: 'Sam', type: 'explorer', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, {});
    t.assert(slotB._innerHTML.indexOf('Crew of 2 synced · satellite emergency check ready.') !== -1,
      'crew of 2: pillar desc carries the crew count (Crew of 2 synced …)');

    // (c) 1 pet only → pet-on-the-trip desc.
    const sbC = buildSandbox({ overrides: { localStorage: mkLs({
      crew_partners_list: JSON.stringify([{ name: 'Koda', type: 'partner', isActive: true }]),
    }) } });
    vm.runInContext(stripEsm(mjsSrc), sbC.sandbox);
    const slotC = buildMockSlot();
    sbC.sandbox.window.mountTripDialerFull(slotC, {});
    t.assert(slotC._innerHTML.indexOf('Crew synced · 1 pet on the trip · satellite emergency check ready.') !== -1,
      '1 pet: pillar desc names the trail partner on the trip');

    // (d) No crew lists → neutral desc (no fabricated composition).
    const sbD = buildSandbox({ overrides: { localStorage: mkLs({}) } });
    vm.runInContext(stripEsm(mjsSrc), sbD.sandbox);
    const slotD = buildMockSlot();
    sbD.sandbox.window.mountTripDialerFull(slotD, {});
    t.assert(slotD._innerHTML.indexOf('Crew synced · satellite emergency check ready.') !== -1 &&
      slotD._innerHTML.indexOf('Crew of ') === -1 &&
      slotD._innerHTML.indexOf('pet on the trip') === -1,
      'no crew lists: neutral crew desc, no fabricated composition');
  });

  await tester.group('plugin-disabled pillars render n/a rows (no button, no credit)', (t) => {
    const lsMock = {
      getItem: function (key) { return key === 'plugin_gearManager' ? 'false' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Plugin disabled — n/a.'),
      'disabled pillar shows the n/a plugin desc');
    t.assert(!/data-tp-full-act="gear"/.test(slot._innerHTML),
      'disabled gear pillar is NOT a drill-down button');
    t.assert(slot._innerHTML.includes('tp-full-item na'),
      'n/a pillar renders with the muted na row style');
  });

  await tester.group('start-date-passed route pillar carries the update-it-now desc', (t) => {
    const lsMock = {
      _store: { td_shell_designer_draft: JSON.stringify({ origin: 'A', destination: 'B', startDate: '2020-01-01T08:00' }) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Start date passed — update it to continue.'),
      'passed start date surfaces the update-it-now route desc');
    t.assert(/data-tp-full-act="route"/.test(slot._innerHTML),
      'passed-start route pillar remains actionable (deep-link to designer)');
  });

  await tester.group('unacknowledged serious hazards keep the weather pillar undone (never 100%)', (t) => {
    const lsMock = {
      _store: {
        td_shell_designer_draft: JSON.stringify({ origin: 'A', destination: 'B', startDate: new Date(Date.now() + 5 * 86400000).toISOString() }),
        td_gear_checklist: JSON.stringify({ Tent: true, Stove: true }),
        td_user_profile: JSON.stringify({ name: 'Alex', emergencyName: 'Maria', emergencyPhone: '+34 600 123 456' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const weatherSvc = { getWeatherData: function () { return { days: [{ wind: 12 }] }; } };

    // (a) All pillars green but RED hazards are unacknowledged → weather pillar
    //     is NOT green (4/5 = 80%, amber badge, weather row is actionable).
    const sbA = buildSandbox({
      overrides: {
        localStorage: lsMock,
        window: { __tdWeatherService: weatherSvc, atHazardsNeedAcknowledgement: function () { return true; } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbA.sandbox);
    const slotA = buildMockSlot();
    sbA.sandbox.window.mountTripDialerFull(slotA, {});
    const badgeA = slotA.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badgeA && badgeA.textContent === '80% Ready',
      'all green but hazards unacknowledged: badge caps at 80% (got ' + (badgeA && badgeA.textContent) + ')');
    t.assert(badgeA && badgeA.classList.contains('tp-badge-warn'),
      'hazards unacknowledged: badge carries the amber warn tint');
    t.assert(slotA._innerHTML.indexOf('Serious hazards need review — confirm in the forecast.') !== -1,
      'hazards unacknowledged: weather row explains the pending review');
    t.assert(/data-tp-full-act="weather"/.test(slotA._innerHTML),
      'hazards unacknowledged: weather row is actionable (drills into Forecast)');

    // (b) Hazards acknowledged → 5/5 = 100% green again.
    const sbB = buildSandbox({
      overrides: {
        localStorage: lsMock,
        window: { __tdWeatherService: weatherSvc, atHazardsNeedAcknowledgement: function () { return false; } },
      },
    });
    vm.runInContext(stripEsm(mjsSrc), sbB.sandbox);
    const slotB = buildMockSlot();
    sbB.sandbox.window.mountTripDialerFull(slotB, {});
    const badgeB = slotB.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badgeB && badgeB.textContent === '100% Ready',
      'hazards acknowledged: badge returns to 100% (got ' + (badgeB && badgeB.textContent) + ')');
    t.assert(!/data-tp-full-act="weather"/.test(slotB._innerHTML),
      'hazards acknowledged: weather row is a static ✓ (no drill-down button)');
  });

  await tester.group('phase detection via mission flags (wrap → dead-weight review)', (t) => {
    const lsMock = {
      getItem: function (key) { return key === 'mission_completed_at' ? '2026-08-22T10:00:00Z' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Dead-Weight'),
      'completed mission renders the dead-weight gear review section');
    var badge = slot.querySelector('[data-bind="at-insp-trip-dialer-badge"]');
    t.assert(badge && badge.textContent === '✅ Complete',
      'wrap phase badge shows Complete');
  });

  await tester.group('active phase: trailhead informational, real stops actionable navigate rows', (t) => {
    const lsMock = {
      _store: {
        mission_deployed_at: '2026-08-22T10:00:00Z',
        td_shell_designer_draft: JSON.stringify({ origin: 'Trailhead', destinations: ['Mid Camp'], destination: 'Summit' }),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('Live Trail Milestones'),
      'deployed mission renders the live milestones section');
    t.assert(slot._innerHTML.includes('Trailhead Departure'),
      'Trailhead Departure milestone still present');
    t.assert(!/aria-label="[^"]*Trailhead Departure[^"]*done"/.test(slot._innerHTML) &&
      !/class="tp-full-check"[^>]*aria-label="[^"]*Trailhead Departure/.test(slot._innerHTML),
      'Trailhead Departure is informational (NO tp-full-check button)');
    t.assert(slot._innerHTML.includes('Mid Camp') && slot._innerHTML.includes('Summit'),
      'remaining stops come from the REAL draft chain (destinations[] + destination)');
    const acts = slot._actNodes.map(function (n) { return n.getAttribute('data-tp-full-act'); });
    t.assert(acts.filter(function (a) { return a === 'map'; }).length === 2,
      'Mid Camp + Summit are actionable navigate rows (map drill-down)');
  });

  await tester.group('restore button clears dismissed suggestions and re-renders', (t) => {
    const lsMock = {
      _store: { td_guide_dismissed_suggestions: JSON.stringify(['weather_shift']) },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('tp-full-restore'),
      'restore control rendered when suggestions are dismissed');
    t.assert(slot._innerHTML.includes('Restore (1)'),
      'restore control shows the dismissed count');
    var clicks = (slot._clickHandlers.click || []).slice();
    t.assert(clicks.length > 0, 'restore button wired a click handler');
    clicks.forEach(function (fn) { fn({ stopPropagation: function () {} }); });
    t.assert(lsMock.getItem('td_guide_dismissed_suggestions') === null,
      'restore clears the dismissed-suggestions storage key');
  });

  await tester.group('dashboard telemetry cards render and wire actions', (t) => {
    const lsMock = {
      _store: {
        td_gear_closet_items: JSON.stringify([{ id: 'g1' }, { id: 'g2' }]),
        saved_routes_list: JSON.stringify([{ id: 'r1' }]),
        favourite_locations: JSON.stringify(['Pin 1', 'Pin 2', 'Pin 3']),
      },
      getItem(k) { return this._store[k] || null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
    };
    const sb = buildSandbox({ overrides: { localStorage: lsMock } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.includes('tp-full-tabs'), 'subheader tabs rendered');
    t.assert(slot._innerHTML.includes('2 Items'), 'gear closet counter reflects stored items (2 Items)');
    t.assert(slot._innerHTML.includes('1 Routes'), 'saved routes counter reflects stored routes (1 Routes)');
    t.assert(slot._innerHTML.includes('3 Pins'), 'favourites counter reflects stored pins (3 Pins)');
  });

  await tester.group('unmountTripDialerFull clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountTripDialerFull(slot, {});
    t.assert(slot._innerHTML.length > 0, 'precondition: mount populated slot');
    sb.sandbox.window.unmountTripDialerFull(slot);
    t.assert(slot._innerHTML === '', 'unmount: slot innerHTML cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
