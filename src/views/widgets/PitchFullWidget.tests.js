/**
 * PitchFullWidget.tests.js — Pitch Guide inspector panel tests.
 *
 * Coverage:
 *   1. Source check.
 *   2. Mount renders panel markup (template + fallback paths).
 *   3. Demo/API-key strategy: missing weather key inserts Add API key banner.
 *   4. Demo/API-key strategy: no live data → banner without CTA.
 *   5. Demo/API-key strategy: live weather → no banner.
 *   6. Unmount clears slot.
 *   7. Compact-drawer footer: Open full pitch guide CTA (live + no-data + modal wiring).
 *
 * Run:    node src/views/widgets/PitchFullWidget.tests.js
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
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
// The shared plugin-enabled owner (js/plugin-enabled.mjs). stripEsm drops the
// widget's import, so the REAL module is installed here exactly as the pitch
// scorers and the hazards owner are — a missing bridge would leave
// `isPluginEnabled` undefined in the vm and every celestial/weather gate would
// throw instead of answering, i.e. the harness would be wrong about the app.
const pluginEnabledSrc = fs.readFileSync(path.join(__dirname, '../../../js/plugin-enabled.mjs'), 'utf8');
function installPluginEnabled(sb) {
  vm.runInContext(stripEsm(pluginEnabledSrc), sb);
}
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'PitchFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    _nodesByFingerprint: {},
    // The drawer body owns ONE delegated click listener (the footer CTAs are
    // re-created by every render), so the slot has to be able to record it —
    // and dispatch to it with a target that answers closest().
    _listeners: {},
    _writes: [],
    addEventListener(evt, fn) { slot._listeners[evt] = fn; },
    contains() { return true; },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) {
      this._writes.push(String(v));
      this._innerHTML = String(v);
      this._textByFingerprint = {};
      this._nodesByFingerprint = {};
    },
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
      const attrOnly = /^\[([a-z-]+)\]$/i.exec(selector);
      if (attrOnly) {
        const attr = attrOnly[1];
        if (this._innerHTML.indexOf(attr) === -1) return null;
        return this._mkNode('[' + attr + ']');
      }
      return null;
    },
    querySelectorAll(selector) {
      const single = this.querySelector(selector);
      return single ? [single] : [];
    },
    _mkNode(fp) {
      const self = this;
      // Cache nodes per fingerprint so listeners bound during render are
      // observable on the same node a later querySelector returns.
      if (self._nodesByFingerprint[fp]) return self._nodesByFingerprint[fp];
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        // Records demo-banner insertions so tests can assert the CTA
        // (mirrors InsightsFullWidget.tests.js buildDemoSlot).
        insertAdjacentHTML: function(position, html) {
          self._textByFingerprint[fp + '|banner'] = (self._textByFingerprint[fp + '|banner'] || '') + html;
        },
        parentNode: {},
        // Delegated dispatch: the body listener asks the click target whether
        // it (or an ancestor) matches the CTA selector.
        closest(sel) {
          if (sel === '[data-pg-camp-checklist]' && fp === '[data-pg-camp-checklist]') return node;
          if (sel === '[data-pg-open-full]' && fp === '[data-pg-open-full]') return node;
          if (sel === '[data-wf-demo-action]' && fp === '[data-wf-demo-action]') return node;
          return null;
        },
      };
      // Record event listeners so tests can assert click wiring.
      node._listeners = {};
      node.addEventListener = function (evt, fn) { node._listeners[evt] = fn; };
      node.setAttribute = function () {};
      node.getAttribute = function () { return null; };
      self._nodesByFingerprint[fp] = node;
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const win = {
    console: console,
    atReadTripDraft: opts.atReadTripDraft || function() { return { origin: 'Test Camp', durationDays: 2 }; },
    atWxService: opts.atWxService,
    PluginKeyAvailability: opts.pluginKeyAvailability || undefined,
    __tdWeatherService: opts.weatherService ? { getWeatherData: opts.weatherService.getWeatherData } : undefined,
    _computePitchScore: function(d) {
      var score = 100;
      if (d.windSpeed > 25) score -= Math.min(30, (d.windSpeed - 25) * 2);
      else if (d.windSpeed > 15) score -= 8;
      if (d.rain > 50) score -= 20;
      else if (d.rain > 30) score -= 10;
      else if (d.rain > 15) score -= 4;
      if (d.moonIllum != null && d.moonIllum > 85) score -= 12;
      else if (d.moonIllum != null && d.moonIllum > 65) score -= 5;
      if (d.temp < 0) score -= 15;
      else if (d.temp < 5) score -= 8;
      if (d.temp > 36) score -= 22;
      else if (d.temp > 32) score -= 14;
      else if (d.temp > 28) score -= 7;
      return Math.max(15, Math.min(100, Math.round(score)));
    },
  };
  const sb = { console, setTimeout, clearTimeout, setInterval, clearInterval, document: {}, window: win, Date };
  vm.createContext(sb);
  // The shared plugin-enabled owner (js/plugin-enabled.mjs) — installed here so
  // every celestial-gate case below exercises the real predicate. These suites
  // flip the plugin with localStorage.plugin_celestial, which is exactly the
  // fallback path the owner implements.
  installPluginEnabled(sb);
  return { sandbox: sb };
}

function liveWeather() {
  return {
    current: { wind: 8, windDeg: 90, gust: 12, temp: 20, rain: 5 },
    days: [
      { current: { wind: 8, windDeg: 90, gust: 12, temp: 20, rain: 5 } },
      { current: { wind: 14, windDeg: 180, gust: 20, temp: 16, rain: 10 } }
    ]
  };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('PitchFullWidget.mjs: static source check', (t) => {
    // The widget imports the shared plugin-enabled owner and nothing else.
    // The original assertion was "no import statements", a snapshot of a file
    // that did not import anything yet; it could not express which import is
    // permitted, so it is replaced by the positive form.
    const imports = [...mjsSrc.matchAll(/^\s*import\s+\{([^}]*)\}\s+from\s+'([^']+)'/gm)];
    t.assert(imports.length === 1, 'exactly one import (the shared plugin owner); found ' + imports.length);
    t.assert(imports[0][2] === '/js/plugin-enabled.mjs',
      'the only import is the shared plugin owner, not ' + (imports[0] && imports[0][2]));
    t.assert(!/function _isCelestialEnabled/.test(mjsSrc),
      'no private celestial-gate copy survives — the shared owner is the only one');
    t.assert(/window\.mountPitchFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountPitchFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('PitchFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders the mockup drawer into the template body', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate; // shell renders the header template first
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('Pitch Guide') !== -1, 'renders drawer status row');
    t.assert(body.indexOf('pg-drawer-svg') !== -1, 'renders the campsite blueprint canvas');
    t.assert(body.indexOf('pg-drawer-windbar') !== -1, 'renders the weather & wind bar');
  });

  await tester.group('drawer interactive controls are emitted', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('data-pg-rotate') !== -1, 'rotation slider emitted');
    t.assert(body.indexOf('data-pg-align') !== -1, 'auto-align button emitted');
    t.assert(body.indexOf('data-pg-shelter="normal"') !== -1, 'shelter quick-selector emitted');
    // The staking kit lives in the shelter card now (no second accordion), and
    // a settled night renders no advice section at all — so the kit line is
    // what every live render must carry.
    t.assert(body.indexOf('pg-drawer-kit') !== -1 && body.indexOf('data-pg-staking') !== -1,
      'the shelter kit line is emitted beside the shelter picker');
    t.assert(body.indexOf('data-wt-day="1"') !== -1, 'day scrubber tabs emitted');
  });

  // User report: "Pitch guide full panel still shows dummy data" — the
  // drawer reads the raw seam; a legacy mock-serving service left on
  // window.__tdWeatherService must be reclaimed via atWxService (the
  // canonical AT weather accessor) so the drawer shows the real server
  // forecast instead of silent mock data.
  await tester.group('drawer routes through atWxService (never a stomped legacy seam)', (t) => {
    let legacyReads = 0;
    const bridgeCalls = [];
    const bridge = {
      getWeatherData: function (origin, refresh, mode) {
        bridgeCalls.push({ origin: origin, mode: mode });
        return liveWeather();
      },
    };
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      // A legacy mock-serving service left on the raw seam — must NOT be read.
      weatherService: { getWeatherData: function () { legacyReads++; return null; } },
      atWxService: function () { return bridge; },
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(bridgeCalls.length === 1 && bridgeCalls[0].origin === 'Yosemite',
      'weather fetch routes through atWxService with the real draft origin');
    t.assert(legacyReads === 0,
      'stomped legacy seam on window.__tdWeatherService is never read');
    t.assert(body.indexOf('pg-drawer-svg') !== -1 && body.indexOf('Pitch Guide') !== -1,
      'drawer renders with live bridge data');
  });

  await tester.group('compact drawer footer: Open full pitch guide CTA', (t) => {
    // User request: the subpanel body needs a footer CTA that escalates to
    // the full-screen Campsite Simulator modal (window.pitchGuideOpenFullPanel
    // — the established .pg-full-modal, same as the AT sidebar tab).
    const build = function (opts) {
      const sb = buildSandbox(Object.assign({
        atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
        weatherService: { getWeatherData: function() { return liveWeather(); } }
      }, opts || {}));
      sb.sandbox.window.pitchGuideOpenFullPanel = function () {};
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
      slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
      sb.sandbox.window.mountPitchFull(slot);
      return { sb, slot, body: slot._textByFingerprint['#at-insp-pitch-body'] || '' };
    };

    // (a) Live state → CTA rendered at the bottom of the drawer.
    const live = build({});
    t.assert(live.body.indexOf('data-pg-open-full') !== -1,
      'CTA emitted in live state');
    t.assert(live.body.indexOf('Full guide') !== -1,
      'CTA label emitted (EN fallback)');

    // (b) No-data state → CTA still present so the drawer can escalate.
    const empty = build({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: undefined
    });
    t.assert(empty.body.indexOf('data-pg-open-full') !== -1,
      'CTA emitted in no-data state');

    // (c) Click on the CTA routes to the full-screen modal opener. The click is
    // dispatched through the body's DELEGATED listener — that is where the
    // wiring lives, so a per-node listener here would prove nothing.
    const opened = [];
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    sb.sandbox.window.pitchGuideOpenFullPanel = function () { opened.push('open'); };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot(); // bare slot → body is the slot itself
    sb.sandbox.window.mountPitchFull(slot);
    const cta = slot.querySelector('[data-pg-open-full]');
    t.assert(!!cta, 'CTA node queryable from the bare-slot body');
    t.assert(typeof slot._listeners.click === 'function',
      'the drawer body carries one delegated click listener');
    if (typeof slot._listeners.click === 'function') {
      slot._listeners.click({ target: cta, stopPropagation: function () {} });
    }
    t.assert(opened.length === 1, 'CTA click calls window.pitchGuideOpenFullPanel once (got ' + opened.length + ')');
  });

  await tester.group('the footer CTAs survive a re-render of the drawer body', (t) => {
    // User report: the Camp Checklist button was in the DOM, looked right and
    // did nothing. Every render path rewrites body.innerHTML, which destroys a
    // listener attached to a button inside it — so a render that emitted the
    // footer without re-binding left the pair inert. The delegated listener
    // lives on the BODY, which survives those writes, so the contract is:
    // rewriting the body must not cost the CTAs their click.
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    const opened = [];
    sb.sandbox.window.pitchGuideOpenFullPanel = function () { opened.push('open'); };
    // The dialog is a <body>-level container; stub just enough of `document` for
    // _openCampChecklist to append it (the assertions below read the stub).
    const appended = [];
    sb.sandbox.document = {
      getElementById: function () { return null; },
      createElement: function () {
        const node = {
          id: '', innerHTML: '', parentNode: null,
          querySelector: function () { return { innerHTML: '', querySelectorAll: function () { return []; }, setAttribute: function () {}, getAttribute: function () { return null; }, classList: { toggle: function () {} }, addEventListener: function () {} }; },
          querySelectorAll: function () { return []; }
        };
        return node;
      },
      body: {
        appendChild: function (n) { appended.push(n); n.parentNode = this; return n; },
        removeChild: function (n) {
          const i = appended.indexOf(n);
          if (i !== -1) appended.splice(i, 1);
          n.parentNode = null;
          return n;
        }
      },
      addEventListener: function () {},
      removeEventListener: function () {}
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot(); // bare slot → body is the slot itself
    sb.sandbox.window.mountPitchFull(slot);
    const delegated = slot._listeners.click;
    t.assert(typeof delegated === 'function', 'body is delegated-wired at mount');

    // A re-render wipes every child node (innerHTML) — exactly what _renderInto
    // does on a day change, a weather refresh or a no-data→live swap.
    slot.innerHTML = '<div class="pg-open-full-cta-row">'
      + '<button type="button" class="pg-open-full-cta" data-pg-camp-checklist>Camp Checklist</button>'
      + '<button type="button" class="pg-open-full-cta" data-pg-open-full>Open full pitch guide</button>'
      + '</div>';
    t.assert(slot._listeners.click === delegated,
      'the re-render neither removed nor replaced the body listener');

    // The dialog belongs to js/camp-checklist.mjs; the drawer hands it the press
    // and the button (so focus comes back here on close).
    const ccCalls = [];
    sb.sandbox.window.CampChecklist = { open: function (o) { ccCalls.push(o || {}); return true; } };
    const cc = slot.querySelector('[data-pg-camp-checklist]');
    t.assert(!!cc, 'the Camp Checklist button is in the re-rendered markup');
    delegated({ target: cc, stopPropagation: function () {} });
    t.assert(ccCalls.length === 1 && ccCalls[0].trigger === cc,
      'clicking it after the re-render still opens the SHARED checklist (calls ' + ccCalls.length + ')');
    t.assert(appended.length === 0, 'and the drawer itself appends nothing');

    const full = slot.querySelector('[data-pg-open-full]');
    delegated({ target: full, stopPropagation: function () {} });
    t.assert(opened.length === 1, 'the sibling full-guide CTA still fires (got ' + opened.length + ')');

    // A seam that throws must not take the drawer with it: the delegate wraps the
    // module's open(), so one failing call cannot break the rest of the footer.
    let threw = false;
    sb.sandbox.window.CampChecklist = { open: function () { threw = true; throw new Error('boom'); } };
    let escaped = null;
    try {
      delegated({ target: slot.querySelector('[data-pg-camp-checklist]'), stopPropagation: function () {} });
    } catch (err) { escaped = err; }
    t.assert(threw, 'the press reaches the shared module');
    t.assert(escaped === null, 'and a failing checklist does not throw out of the click owner');

    // The mount's loading pass: _renderSkeleton renders INTO the body it is
    // handed. Called with no argument it returned undefined, so the panel was
    // painted with the literal text "undefined" for a frame.
    const sk = buildSandbox({ atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; } });
    vm.runInContext(stripEsm(mjsSrc), sk.sandbox);
    const skSlot = buildMockSlot();
    sk.sandbox.window.mountPitchFull(skSlot);
    t.assert(skSlot._writes.length > 0 && skSlot._writes[0].indexOf('pg-skeleton') !== -1,
      'the mount paints the loading skeleton (first write: ' + String(skSlot._writes[0]).slice(0, 40) + ')');
    const sub = buildSandbox({ atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; } });
    vm.runInContext(stripEsm(mjsSrc), sub.sandbox);
    const subSlot = buildMockSlot();
    sub.sandbox.window.mountPitchSubPanel(subSlot, {});
    t.assert(subSlot._writes.length > 0 && subSlot._writes[0].indexOf('pg-skeleton') !== -1,
      'the sub-panel mount paints the same skeleton (first write: ' + String(subSlot._writes[0]).slice(0, 40) + ')');

    // The dialog's day tabs are rendered synchronously, so an unbounded
    // durationDays off the draft would ask for thousands of them. (A 40-day
    // draft: past the 31-day cap, but still small enough that the drawer
    // itself renders — the point is the DIALOG's tab count.)
    const wild = buildSandbox({
      atReadTripDraft: function () { return { origin: 'Yosemite', durationDays: 40, nights: 40 }; },
      weatherService: { getWeatherData: function () { return liveWeather(); } }
    });
    const wildAppended = [];
    wild.sandbox.document = {
      getElementById: function () { return null; },
      createElement: function () {
        return {
          id: '', innerHTML: '', parentNode: null,
          querySelector: function () { return { innerHTML: '', querySelectorAll: function () { return []; }, setAttribute: function () {}, getAttribute: function () { return null; }, classList: { toggle: function () {} }, addEventListener: function () {} }; },
          querySelectorAll: function () { return []; }
        };
      },
      body: {
        appendChild: function (n) { wildAppended.push(n); n.parentNode = this; return n; },
        removeChild: function (n) { const i = wildAppended.indexOf(n); if (i !== -1) wildAppended.splice(i, 1); n.parentNode = null; return n; }
      },
      addEventListener: function () {},
      removeEventListener: function () {}
    };
    vm.runInContext(stripEsm(mjsSrc), wild.sandbox);
    const wildSlot = buildMockSlot();
    wild.sandbox.window.mountPitchFull(wildSlot);
    wild.sandbox.document.getElementById = function () { return null; };
    wildSlot._listeners.click({ target: wildSlot.querySelector('[data-pg-camp-checklist]'), stopPropagation: function () {} });
    // The night tabs belong to the module, and IT bounds them: a 40-day draft
    // renders 31 nights, not thousands. The drawer is not in that path any more —
    // it only presses the seam and appends nothing.
    wild.sandbox.window.CampChecklist = { open: function () { return true; } };
    wildSlot._listeners.click({ target: wildSlot.querySelector('[data-pg-camp-checklist]'), stopPropagation: function () {} });
    t.assert(wildAppended.length === 0,
      'the drawer appends no dialog of its own (left ' + wildAppended.length + ')');
    const ccModule = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'js', 'camp-checklist.mjs'), 'utf8');
    t.assert(/DAY_CAP = 31/.test(ccModule) && /Math\.min\(DAY_CAP/.test(ccModule),
      'the checklist clamps the nights it will render (DAY_CAP)');
  });

  await tester.group('day scrubber is scoped to the trip window (1-day trip shows 1 day)', (t) => {
    // User report (same as the widget card): a 1-day trip must show one
    // itinerary day, not the whole forecast. Uses the canonical
    // atTripWindowDays seam (calendar-day window, duration = max(1,
    // round(durationDays))).
    const dayBase = function (dayOffset) {
      return new Date(2026, 7, 20 + dayOffset, 0, 0, 0).getTime() / 1000;
    };
    const mkDay = function (offset) {
      return {
        dt: dayBase(offset),
        current: { wind: 8, windDeg: 90, gust: 12, temp: 20, rain: 5 },
        peak: { wind: 10, windDeg: 100, temp: 24, rain: 5 },
      };
    };
    const mkWindowDays = function (days, draft) {
      if (!Array.isArray(days) || !days.length) return days;
      draft = draft || {};
      var start = new Date(draft.startDate);
      if (isNaN(start.getTime())) return days;
      var duration = Math.max(1, Math.round(Number(draft.durationDays)) || 1);
      var dayStart = new Date(start.getTime());
      dayStart.setHours(0, 0, 0, 0);
      var startMs = dayStart.getTime();
      var endMs = startMs + duration * 86400000;
      var out = [];
      for (var i = 0; i < days.length; i++) {
        var d = days[i];
        if (!d || typeof d.dt !== 'number') return days;
        var ms = d.dt * 1000;
        if (ms >= startMs && ms < endMs) out.push(d);
      }
      return out;
    };

    // (a) 1-day trip → pitch guide is hidden (overnight-only).
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-20T08:00', durationDays: 1 }; },
      weatherService: { getWeatherData: function() {
        return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 }, days: [mkDay(0), mkDay(1), mkDay(2)] };
      } }
    });
    sb.sandbox.window.atTripWindowDays = mkWindowDays;
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('data-wt-day="1"') === -1,
      '1-day trip hides the pitch guide (got: ' + (body.match(/data-wt-day="/g) || []).length + ' tabs)');

    // (b) 2-day trip → two itinerary days.
    const sb2 = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-20T08:00', durationDays: 2 }; },
      weatherService: { getWeatherData: function() {
        return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 }, days: [mkDay(0), mkDay(1), mkDay(2)] };
      } }
    });
    sb2.sandbox.window.atTripWindowDays = mkWindowDays;
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    slot2.innerHTML = sb2.sandbox.window.PitchFullTemplate;
    sb2.sandbox.window.mountPitchFull(slot2);
    const body2 = slot2._textByFingerprint['#at-insp-pitch-body'] || '';
    const chips2 = (body2.match(/data-wt-day="/g) || []).length;
    t.assert(chips2 === 2, '2-day trip emits 2 itinerary days (got ' + chips2 + ')');
  });

  await tester.group('mount fallback path fills the bare slot', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot(); // no template wrapper
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(slot._innerHTML.indexOf('Pitch Guide') !== -1, 'fallback renders the drawer html');
  });

  await tester.group('demo/API-key strategy: missing weather key inserts Add API key banner', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      pluginKeyAvailability: { computeStatus: function() { return { available: false }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const banner = slot._textByFingerprint['#at-insp-pitch-body|banner'] || '';
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('data-wf-demo-action="apikeys"') !== -1,
      'Add API key CTA rendered when weather key is missing');
    t.assert(body.indexOf('Add API key') !== -1, 'CTA label rendered');
    t.assert(body.indexOf('pg-drawer-svg') === -1,
      'no fabricated drawer is rendered without live weather');
    t.assert(body.indexOf('Lake Serene Shore') === -1,
      'no fabricated campsite is rendered without live weather');
  });

  await tester.group('demo/API-key strategy: no live data → banner without CTA', (t) => {
    const sb = buildSandbox({ atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('Live pitch conditions unavailable') !== -1,
      'no-data title explains why the pitch score is unavailable');
    t.assert(body.indexOf('Connect live weather data') !== -1,
      'no-data body explains the required source');
    t.assert(body.indexOf('data-wf-demo-action') === -1,
      'no Add API key CTA when the key state is unknown');
    t.assert(body.indexOf('pg-drawer-svg') === -1,
      'no fabricated drawer is rendered without live weather');
    t.assert(body.indexOf('Sample conditions are shown') === -1,
      'no sample-condition explanation suggests fabricated data');
  });

  await tester.group('demo/API-key strategy: live weather keeps no banner', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(!(slot._textByFingerprint['#at-insp-pitch-body|banner'] || ''),
      'no demo banner when live weather is available');
  });

  await tester.group('celestial plugin OFF: moon phase not fetched for the full pitch guide', (t) => {
    // User request (extended gate): moon phase/illumination is celestial-
    // owned — with the celestial plugin disabled the full guide must not
    // call atComputeLunarPhase, even though it is on window.
    const calls = [];
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-14T06:00', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    sb.sandbox.window.localStorage = {
      getItem: function (k) { return k === 'plugin_celestial' ? 'false' : null; },
      setItem: function () {}, removeItem: function () {},
    };
    sb.sandbox.window.atComputeLunarPhase = function () { calls.push('moon'); return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(calls.length === 0, 'atComputeLunarPhase NOT called when the celestial plugin is off');

    // Plugin on → the moon factor is fetched for the sleep-quality score.
    const calls2 = [];
    const sb2 = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-14T06:00', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    sb2.sandbox.window.atComputeLunarPhase = function () { calls2.push('moon'); return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; };
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    slot2.innerHTML = sb2.sandbox.window.PitchFullTemplate;
    sb2.sandbox.window.mountPitchFull(slot2);
    t.assert(calls2.length > 0, 'atComputeLunarPhase called when the celestial plugin is on');
  });

  await tester.group('Spanish locale reaches the drawer markup', (t) => {
    const esDict = {
      'widget.pitch.full.heading': 'Rumbo',
      'widget.pitch.full.title': 'Inspector de guía de campamento',
      'widget.pitch.full.gustsTemp': 'Ráfagas {g} km/h · 🌡️ {t}°C',
      'widget.pitch.full.shelter.tarp': 'Lona',
      'widget.pitch.full.canvasAria': 'Plano del campamento: simulador de orientación de tienda',
      'widget.pitch.full.activeShelter': 'Refugio',
    };
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    sb.sandbox.window.globalT = function (k) { return esDict[k]; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('Inspector de guía de campamento') !== -1, 'status title localized');
    t.assert(body.indexOf('Rumbo') !== -1, 'heading label localized');
    t.assert(body.indexOf('Ráfagas 12 km/h') !== -1, 'wind-bar gust line localized');
    t.assert(body.indexOf('Lona') !== -1, 'shelter quick-selector option localized');
    t.assert(body.indexOf('Refugio') !== -1, 'shelter label localized');
    t.assert(body.indexOf('simulador de orientación de tienda') !== -1, 'blueprint aria-label localized');
  });

  await tester.group('tactical-advice accordion is populated (full-panel derived advice parity)', (t) => {
    // User report: the drawer's 🎯 tactical accordion showed only its header
    // on calm nights — the old 3-canned wind/rain list produced nothing.
    // Now the drawer derives the SAME advice the full modal shows (same
    // thresholds + widget.pitch.adv.* keys) with a settled-night fallback,
    // so the accordion body is never empty on live weather.

    // (a) Calm live day → accordion shows the settled-night fallback.
    const calm = {
      current: { wind: 8, windDeg: 90, gust: 10, temp: 20, rain: 5 },
      days: [{ current: { wind: 8, windDeg: 90, gust: 10, temp: 20, rain: 5 } }]
    };
    const sbCalm = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-20T08:00', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return calm; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sbCalm.sandbox);
    const slotCalm = buildMockSlot();
    slotCalm.innerHTML = sbCalm.sandbox.window.PitchFullTemplate;
    sbCalm.sandbox.window.mountPitchFull(slotCalm);
    const calmBody = slotCalm._textByFingerprint['#at-insp-pitch-body'] || '';
    // Calm-only advice is not content in a compact drawer: it restates the
    // score badge, so the whole section is omitted instead of offering a tap
    // to read "settled conditions".
    t.assert(calmBody.indexOf('pg-advice-item') === -1, 'calm night renders no advice section');
    t.assert(calmBody.indexOf('Calm night') === -1 && calmBody.indexOf('Settled conditions') === -1,
      'the calm reassurance is not shipped (it only repeated the score badge)');
    t.assert(calmBody.indexOf('data-pg-collapse') === -1,
      'and no empty accordion is left behind');

    // (b) High-wind day → the modal's windHigh advice (severity first).
    const windy = {
      current: { wind: 30, windDeg: 90, gust: 48, temp: 2, rain: 0 },
      days: [{ current: { wind: 30, windDeg: 90, gust: 48, temp: 2, rain: 0 } }]
    };
    const sbWind = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-20T08:00', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return windy; } }
    });
    vm.runInContext(stripEsm(mjsSrc), sbWind.sandbox);
    const slotWind = buildMockSlot();
    slotWind.innerHTML = sbWind.sandbox.window.PitchFullTemplate;
    sbWind.sandbox.window.mountPitchFull(slotWind);
    const windBody = slotWind._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(windBody.indexOf('High wind') !== -1, 'windHigh advice surfaces on a gusty night');
    t.assert(windBody.indexOf('Gust risk') !== -1, 'gustDelta advice surfaces (48 vs 30 km/h)');
    t.assert(windBody.indexOf('Cold wind-chill') !== -1, 'chill advice surfaces at 2°C + wind (same rule as the full modal)');
  });

  await tester.group('Auto-Align button sits beside the orient slider strip', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    const orient = body.indexOf('pg-drawer-orient');
    const align = body.indexOf('data-pg-align');
    const windbarAlign = body.indexOf('pg-drawer-windbar');
    t.assert(orient !== -1 && align !== -1, 'orient strip and align button both emitted');
    t.assert(align > orient, 'Auto-Align emitted inside the orient slider strip (to its right)');
    t.assert(windbarAlign !== -1 && align > windbarAlign,
      'Auto-Align no longer sits inside the weather wind bar');
    t.assert(body.indexOf('pg-drawer-align') !== -1, 'align button carries the drawer-align class');
  });

  await tester.group('Spanish locale: derived advice + align label reach the drawer', (t) => {
    const esDict = {
      'widget.pitch.autoAlign': 'Alinear con el viento',
      'widget.pitch.adv.windHigh.title': 'Viento fuerte',
      'widget.pitch.adv.windHigh.desc': 'Usa el montaje de tormenta: poca altura contra el viento.',
    };
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-20T08:00', durationDays: 2 }; },
      weatherService: { getWeatherData: function() {
        return { current: { wind: 30, windDeg: 90, gust: 48, temp: 2, rain: 0 },
                 days: [{ current: { wind: 30, windDeg: 90, gust: 48, temp: 2, rain: 0 } }] };
      } }
    });
    sb.sandbox.window.globalT = function (k) { return esDict[k]; };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    t.assert(body.indexOf('Alinear con el viento') !== -1, 'Auto-Align label localized in the orient strip');
    t.assert(body.indexOf('Viento fuerte') !== -1, 'derived wind advice localized (Viento fuerte)');
    t.assert(body.indexOf('Usa el montaje de tormenta') !== -1, 'derived wind description localized');
    t.assert(body.indexOf('High wind') === -1, 'English wind copy does not leak when ES dict wired');
  });

  await tester.group('drawer honors each day\u2019s own moon and drops fabricated canvas labels', (t) => {
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', startDate: '2026-08-20T08:00', durationDays: 2 }; },
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    sb.sandbox.window.atComputeLunarPhase = function (d) {
      const iso = (d && d.startDate) || '';
      return iso.indexOf('2026-08-20') !== -1
        ? { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }
        : { phaseName: 'New Moon', illumination: 5, fraction: 0 };
    };
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    // User request: no day dots. Both days still show their own strong pitch
    // score — on the tab (data-wt-score + tooltip), the number the dot's colour
    // used to come from.
    const dayScores = [];
    const re = /data-wt-score="(\d+)"/g;
    let m;
    while ((m = re.exec(body)) !== null) dayScores.push(Number(m[1]));
    t.assert(body.indexOf('day-dot') === -1, 'the drawer day tabs render NO day dot (user request)');
    t.assert(dayScores.length === 2, 'one scored tab per day (got ' + JSON.stringify(dayScores) + ')');
    t.assert(dayScores[0] >= 80 && dayScores[1] >= 80,
      'per-day moon drives per-day scores: ' + JSON.stringify(dayScores));
    t.assert(body.indexOf('GRANITE SHIELD') === -1, 'no fabricated GRANITE SHIELD caption');
    t.assert(body.indexOf('Safe 85m') === -1, 'no fabricated creek distance caption');
  });

  await tester.group('drawer grades the camp-hour slot (sunset+30\'), not the hot daytime peak', (t) => {
    // Parity with the full modal + trip-score blend: the drawer's day chips
    // must grade the night you pitch (nearest hourly row to sunset + 30')
    // so a 38° afternoon never heat-dings a cool evening campout.
    const at = function (h, m) { return new Date(2026, 7, 20, h, m || 0).getTime() / 1000; };
    const sb = buildSandbox({
      atReadTripDraft: function() { return { origin: 'Yosemite', durationDays: 2 }; },
      weatherService: { getWeatherData: function() {
        return {
          current: { wind: 8, windDeg: 90, gust: 12, temp: 38, rain: 5 },
          days: [{
            dt: at(0, 0),
            current: { wind: 8, windDeg: 90, gust: 12, temp: 38, rain: 5 },
            peak: { wind: 8, windDeg: 90, temp: 38, rain: 5 },
            sunset: '20:00',
            hourly: [
              { dt: at(19), slot: { temp: 37, wind: 8, windDeg: 90, rain: 5 } },
              { dt: at(20), slot: { temp: 18, wind: 8, windDeg: 90, rain: 5 } },
              { dt: at(21), slot: { temp: 17, wind: 8, windDeg: 90, rain: 5 } }
            ]
          }]
        };
      } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    const body = slot._textByFingerprint['#at-insp-pitch-body'] || '';
    const scores = [];
    const re = /data-wt-score="(\d+)"/g;
    let m;
    while ((m = re.exec(body)) !== null) scores.push(Number(m[1]));
    t.assert(scores.length === 1, 'one scored drawer day tab found (got ' + JSON.stringify(scores) + ')');
    t.assert(scores[0] >= 80,
      'cool 20:00 camp slot (18°) scores in the strong band (got ' + JSON.stringify(scores) + ')');
  });

  await tester.group('shelter quick-selector: persisted state + always-visible staking kit', (t) => {
    // User report: "the shelter grid doesn't seem to work". The click now
    // (a) persists the selection so re-renders (day scrubber, rotation)
    // keep it instead of resetting to Normal, and (b) auto-opens the
    // staking accordion so picking a shelter has a visible effect (the
    // kit summary was previously hidden in a collapsed section).
    t.assert(/var _activeShelter = 'normal';/.test(mjsSrc),
      'module shelter state declared with Normal default');
    t.assert(/var on = s\.key === _activeShelter;/.test(mjsSrc),
      'shelter picker keys the active class on _activeShelter (persisted)');
    t.assert(/_activeShelter = btn\.getAttribute\('data-pg-shelter'\)/.test(mjsSrc),
      'click handler writes _activeShelter from the clicked button');
    t.assert(mjsSrc.indexOf('data-pg-staking') !== -1 && mjsSrc.indexOf('pg-drawer-kit') !== -1,
      'the kit line is rendered inside the shelter card');
    t.assert(!/accordion\.classList\.add\('open'\);/.test(mjsSrc),
      'no auto-open hack is needed — the kit is always visible');
  });

  await tester.group('rotation slider updates the canvas via SVG-native attributes', (t) => {
    t.assert(/tent\.setAttribute\('transform', 'translate\(200, 155\) rotate\(' \+ rot/.test(mjsSrc),
      'tent rotation applied as an SVG transform attribute (pivots at the anchor, not the viewBox centre)');
    t.assert(/tent\.style\.transform = ''/.test(mjsSrc),
      'stale inline CSS transform cleared so it cannot override the attribute');
    t.assert(/door\.setAttribute\('transform', 'translate\(' \+ doorX\.toFixed\(1\)/.test(mjsSrc),
      'door annotation transform updated as an SVG attribute');
    t.assert(/door\.style\.transform = ''/.test(mjsSrc),
      'door stale inline transform cleared');
  });

  await tester.group('camp checklist: the drawer presses the ONE shared module', (t) => {
    // This surface used to carry its own copy of the dialog — items, night tabs,
    // storage, an inline layer and its own Escape handler — while the compact
    // widget and the Pitch Guide's stylesheet carried two more. Three copies is
    // three checklists. The implementation is js/camp-checklist.mjs now, and
    // every surface presses the same seam, so a tick made on one is visible on
    // all of them.
    const fullSrc = mjsSrc;
    t.assert(fullSrc.indexOf('cc-modal-container') === -1 && fullSrc.indexOf('.cc-modal-backdrop') === -1,
      'the drawer builds no dialog and ships no .cc-* rules');
    t.assert(/window\.CampChecklist/.test(fullSrc),
      'it reaches the one implementation through the documented bridge');
    t.assert(/data-pg-camp-checklist/.test(fullSrc),
      'and its footer CTA is still the Camp Checklist button');
    const panelSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'panels', 'PitchGuidePanel.mjs'), 'utf8');
    t.assert(panelSrc.indexOf('data-pg-camp-checklist') !== -1,
      'the Pitch Guide full panel offers the same checklist');
    t.assert(/window\.CampChecklist/.test(panelSrc),
      'through the same module (no second implementation)');
    const panelCss = fs.readFileSync(path.join(__dirname, '..', '..', 'panels', 'PitchGuidePanel.css'), 'utf8');
    t.assert(panelCss.indexOf('.cc-modal-backdrop') === -1 && panelCss.indexOf('.cc-row') === -1,
      'and the guide\u2019s stylesheet no longer defines a camp dialog of its own');
  });

  await tester.group('the drawer header names the place instead of printing coordinates', (t) => {
    // User request: `<div class="pg-drawer-status-sub">38.9840,-3.9298</div>` —
    // "if we have the location name, it is better if we try to show it". The
    // designer keeps the name BESIDE the raw origin (originName / cityInput);
    // the drawer read `origin` alone, so a trip pinned to a map point showed a
    // coordinate pair where a name existed. Precedence matches the Active Trip
    // view's own place label: originName → cityInput → origin.
    const TD = function (value) {
      const s = String(value == null ? '' : value).trim();
      const m = /^(-?\d{1,2}\.?\d*)\s*,\s*(-?\d{1,3}\.?\d*)\s*$/.exec(s);
      if (m) {
        const lat = parseFloat(m[1]);
        const lon = parseFloat(m[2]);
        if (!isNaN(lat) && !isNaN(lon)) {
          if (lat === 38.9840 && lon === -3.9298) return 'My location';
          return lat.toFixed(2) + ', ' + lon.toFixed(2);
        }
      }
      return s;
    };
    const header = function (draft) {
      const sb = buildSandbox({
        atReadTripDraft: function () { return draft; },
        weatherService: { getWeatherData: function () { return liveWeather(); } }
      });
      sb.sandbox.window.tdFormatLocation = TD;
      vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
      const slot = buildMockSlot();
      sb.sandbox.window.mountPitchFull(slot);
      const body = slot.innerHTML || '';
      // The place is the TITLE; the sub-line carries only extras (elevation /
      // exposure) and is omitted when there are none.
      const m = /<div class="pg-drawer-status-title">[\s\S]*?<span>([^<]*)<\/span>/.exec(body);
      return m ? m[1] : '(no header)';
    };

    t.assert(header({ origin: '38.9840,-3.9298', originName: 'Villanueva de los Infantes', durationDays: 2 })
      .indexOf('Villanueva de los Infantes') === 0,
    'the trip name wins over the raw coordinate origin');
    t.assert(header({ origin: '38.9840,-3.9298', cityInput: 'Malagon', durationDays: 2 })
      .indexOf('Malagon') === 0,
    'cityInput is the second name candidate');
    t.assert(!/38\.9840,-3\.9298/.test(header({ origin: '38.9840,-3.9298', durationDays: 2 })),
      'a coords-only origin is formatted, never printed raw');
    t.assert(header({ origin: '38.9840,-3.9298', durationDays: 2 }).indexOf('My location') === 0,
      'coordinates that ARE the stored home location read "My location"');
    t.assert(header({ origin: 'Malagon', durationDays: 2 }).indexOf('Malagon') === 0,
      'a named origin still shows its name');

    // No tdFormatLocation seam (the module's standalone path) must not lose
    // the name either — the raw candidate is the fallback.
    const bare = buildSandbox({
      atReadTripDraft: function () { return { origin: '38.9840,-3.9298', originName: 'Sierra', durationDays: 2 }; },
      weatherService: { getWeatherData: function () { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), bare.sandbox);
    const bareSlot = buildMockSlot();
    bare.sandbox.window.mountPitchFull(bareSlot);
    const bareBody = bareSlot.innerHTML || '';
    const bareTitle = /<div class="pg-drawer-status-title">[\s\S]*?<span>([^<]*)<\/span>/.exec(bareBody);
    t.assert(bareTitle && bareTitle[1].indexOf('Sierra') === 0,
      'and without the seam the name still wins (got: ' + (bareTitle ? bareTitle[1] : '(none)') + ')');
    t.assert(bareBody.indexOf('pg-drawer-status-sub') === -1,
      'the place is not repeated under itself (the sub-line is omitted when it has no extras)');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({
      weatherService: { getWeatherData: function() { return liveWeather(); } }
    });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    slot.innerHTML = sb.sandbox.window.PitchFullTemplate;
    sb.sandbox.window.mountPitchFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountPitchFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
