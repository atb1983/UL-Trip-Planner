/**
 * PitchWidget.tests.js — Pitch Guide overview card tests.
 *
 * Coverage:
 *   1. Source check.
 *   2. Mount renders card markup.
 *   3. Demo/API-key strategy: missing weather key → "Demo data" badge + CTA.
 *   4. Demo/API-key strategy: no live data → "Limited data" badge.
 *   5. Demo/API-key strategy: live weather keeps the quality-grade badge.
 *   6. Unmount clears slot.
 *
 * Run:    node src/views/widgets/PitchWidget.tests.js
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
// The shared plugin-enabled owner (js/plugin-enabled.mjs). stripEsm drops the
// widget's import, so the REAL module is installed here exactly as the pitch
// scorers and the hazards owner are — a missing bridge would leave
// `isPluginEnabled` undefined in the vm and every celestial/weather gate would
// throw instead of answering, i.e. the harness would be wrong about the app.
const pluginEnabledSrc = fs.readFileSync(path.join(__dirname, '../../../js/plugin-enabled.mjs'), 'utf8');
function installPluginEnabled(sb) {
  vm.runInContext(stripEsm(pluginEnabledSrc), sb);
}
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'PitchWidget.mjs'), 'utf8');
// PitchWidget calls window.BaseWidget.header/container at mount time, so the
// real BaseWidget must be loaded into the sandbox first (mirrors the app's
// include order).
const baseWidgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'BaseWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _clickHandlers: {},
    _textByFingerprint: {},
    // The card's actions are owned by the SLOT (one delegated listener), so
    // the harness has to be able to receive that binding — the per-node
    // listeners it used to capture no longer exist on purpose.
    addEventListener(type, fn) {
      if (type === 'click') slot._clickHandlers['slot-click'] = fn;
      if (type === 'keydown') slot._clickHandlers['slot-keydown'] = fn;
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
      if (selector === '.widget') {
        return {
          style: {},
          addEventListener: function (type, fn) {
            if (type === 'click') {
              slot._clickHandlers['widget-click'] = fn;
            }
          },
          querySelector: function () { return null; },
        };
      }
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
    querySelectorAll(selector) {
      const single = this.querySelector(selector);
      return single ? [single] : [];
    },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: { setProperty: function() {} },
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
  const storage = opts.storage || {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem() {},
      removeItem() {},
    },
    navigator: { language: 'en-XX' },
    addEventListener() {},
    console: console,
    PluginKeyAvailability: opts.pluginKeyAvailability || undefined,
    __tdWeatherService: opts.weatherService ? { getWeatherData: opts.weatherService.getWeatherData } : undefined,
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  // The shared plugin-enabled owner (js/plugin-enabled.mjs) — installed here so
  // every celestial-gate case below exercises the real predicate. These suites
  // flip the plugin with localStorage.plugin_celestial, which is exactly the
  // fallback path the owner implements.
  installPluginEnabled(sb);
  return { sandbox: sb };
}

// Overnight camp days (user request): an overnight trip that camps D1 and not
// D2 must SAY so on this widget. The schedule contract owns which nights camp;
// a draft with no `overnightCamps` produces no note rather than a guess.
async function pitchCampNoteHtml(camps) {
  const sb = buildSandbox({
    weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
  });
  sb.sandbox.window.UL_ICONS = { svgCamp: '<svg class="ul-ico-svg" data-ico="camp"></svg>', svgMoon: '<svg class="ul-ico-svg" data-ico="moon"></svg>' };
  sb.sandbox.window.atReadTripDraft = function () {
    return {
      startDate: '2026-11-16T08:00',
      durationDays: 2,
      itinerarySchedule: { overnightCamps: camps }
    };
  };
  vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
  vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
  const slot = buildMockSlot();
  sb.sandbox.window.mountPitchWidget(slot);
  return slot._innerHTML;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('PitchWidget.mjs: static source check', (t) => {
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
    t.assert(/window\.mountPitchWidget\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountPitchWidget\s*=/.test(mjsSrc), 'unmount attached');
  });

  await tester.group('camp days: the widget says which night camps and which does not', async (t) => {
    const oneNight = await pitchCampNoteHtml([{ dayIndex: 0, name: 'Refugio' }]);
    t.assert(/data-pw-camp-note="1"/.test(oneNight), 'a camp night is stated as such');
    t.assert(oneNight.indexOf('Camp night 1') !== -1, 'and names the night it belongs to');

    const secondNight = await pitchCampNoteHtml([{ dayIndex: 1 }]);
    t.assert(/class="pw-lift-info"/.test(secondNight), 'a day with no planned camp shows lift/departure info');
    t.assert(/data-pw-camp-note="0"/.test(secondNight) === false, 'no camp-night note element is shown for a lift/departure day');
    t.assert(/widget\.pitch\.lift\.title|Lift camp and depart/.test(secondNight),
      'the lift/departure state is labeled on the selected (non-camp) day');

    const derived = await pitchCampNoteHtml([]);
    t.assert(derived.indexOf('data-pw-camp-note') === -1,
      'no schedule → no claim about which nights camp');
    t.assert(/class="pw-lift-info"/.test(derived) === false,
      'no schedule → no lift/departure claim');

    // ONE LIFT BOX, NOT TWO (user request 2026-11-29: "remove unnecesary
    // stuff"). A break-camp day used to render `pw-lift-info` AND the older
    // mini "Break camp" box, both naming the same departure time.
    t.assert((secondNight.match(/class="pw-lift-info"/g) || []).length === 1,
      'a break-camp day states its departure once');
    t.assert(secondNight.indexOf('pw-mini-box') === -1,
      'and the duplicate mini box is gone');
  });

  await tester.group('mount renders pitch card markup', (t) => {
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(slot._innerHTML.indexOf('class="widget pitch-widget"') !== -1, 'renders widget container');
    t.assert(slot._innerHTML.indexOf('Pitch Guide') !== -1, 'renders title');
    t.assert(slot._innerHTML.indexOf('pw-score-ring') !== -1, 'renders score ring');
    // SIMPLER CARD (user request 2026-11-29: "make it simpler and more visually
    // appealing, remove unnecesary stuff"): the tent glyph lives in the header
    // and the mini preview only — not again beside the sentence, nor on both
    // buttons — and the card carries ONE accent action.
    t.assert(slot._innerHTML.indexOf('pw-pitch-ico') === -1,
      'the orientation sentence carries no repeated tent glyph');
    t.assert(/pw-actions[\s\S]{0,400}<\/div>/.test(slot._innerHTML)
      && /pw-actions[\s\S]{0,300}<\/div>/.test(slot._innerHTML)
      && !/pw-actions[\s\S]{0,300}<svg/.test(slot._innerHTML),
      'the action row is words only');
    t.assert(/class="pw-actions"/.test(slot._innerHTML)
      && /id="pwBtnFullGuide"/.test(slot._innerHTML)
      && /pw-btn-full/.test(slot._innerHTML),
      'a camp day offers the guide as the single accent action');
    // ORIENTATION IS A PICTURE (user request 2026-12-04: "the user doesn't know
    // at a glance the orientation of the tent … less text and more visual"):
    // a compass dial with the wind arrow on its own bearing and the tent turned
    // so its door faces downwind — not a two-line sentence.
    const html = slot._innerHTML;
    t.assert(/class="pw-dir-svg"/.test(html), 'the card draws an orientation dial');
    t.assert(/rotate\(90 50 50\)/.test(html), 'wind from E (90°) draws the arrow on that bearing');
    t.assert(/rotate\(270 50 50\)/.test(html), 'and the tent turns its door the opposite way (270°)');
    t.assert(/aria-label="Wind from E; tent door facing W"/.test(html), 'the dial states both bearings for screen readers');
    t.assert(html.indexOf('pw-pitch-txt') === -1, 'the old orientation sentence is gone from the card');
    t.assert(/pw-dir-cap[^>]*><b>E<\/b> wind/.test(html), 'the caption is two words, not a paragraph');
  });

  await tester.group('clicking the widget opens the full Pitch Guide in a right-side subpanel overlay', (t) => {
    const subpanelCalls = [];
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    sb.sandbox.window.openWidgetSubPanel = function (id, opts) { subpanelCalls.push({ id: id, opts: opts }); };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    const clickFn = slot._clickHandlers['slot-click'];
    t.assert(typeof clickFn === 'function', 'slot answers the card click');
    if (typeof clickFn === 'function') {
      // A click on the card chrome: inside the pitch card, on no control.
      clickFn({
        type: 'click',
        target: { closest: function (sel) { return sel === '.pitch-widget' ? {} : null; } },
        stopPropagation: function () {},
      });
    }
    t.assert(subpanelCalls.length === 1 && subpanelCalls[0].id === 'pitch',
      'click calls openWidgetSubPanel("pitch")');
    t.assert(subpanelCalls[0].opts.title === 'Pitch Guide',
      'subpanel title is Pitch Guide');
    t.assert(subpanelCalls[0].opts.icon === '🏕️',
      'subpanel icon is tent');
  });

  await tester.group('card actions are owned by the SLOT, so a re-render cannot orphan them', (t) => {
    // User report: '<button type="button" class="pw-btn"
    // id="pwBtnCampChecklist">🏕️ Camp Checklist</button> this is not
    // working'. Measured in the served app: after a render path rewrites the
    // card markup (the AT already re-attaches the WAM because "async renders
    // wipe" the card's children), the button is still on screen, focusable
    // and completely inert — its listener died with the node. The SLOT is the
    // node the shell owns and never rebuilds, so the click is owned there.
    // Same contract as PitchFullWidget._bindFullGuideCta.
    t.assert(/pwCcBtn\.addEventListener/.test(mjsSrc) === false,
      'no per-node listener on #pwBtnCampChecklist');
    t.assert(/slotEl\.addEventListener\('click'/.test(mjsSrc),
      'the slot carries the delegated click owner');
    // …and a document-level fallback covers the case the slot cannot: a render
    // path that copies the card into a NEW node without re-mounting (no
    // listener in between, button on screen and inert). Guarded so N cards
    // install one fallback, not N.
    t.assert(/__pwCardFallbackBound/.test(mjsSrc)
      && /pwDoc\.addEventListener\('click'/.test(mjsSrc),
      'a once-per-document fallback owner answers the card actions');

    // Behaviour: the slot handler answers the button — and keeps answering
    // after the markup is rewritten under it.
    const appended = [];
    function makeListEl() {
      return {
        innerHTML: '',
        querySelectorAll: function () { return []; },
      };
    }
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    sb.sandbox.document = {
      getElementById: function () { return null; },
      createElement: function () {
        return {
          id: '',
          innerHTML: '',
          parentNode: { removeChild: function () {} },
          querySelector: function (sel) { return sel === '#cc-list' ? makeListEl() : null; },
          querySelectorAll: function () { return []; },
        };
      },
      body: { appendChild: function (node) { appended.push(node); } },
      addEventListener: function () {},
    };
    sb.sandbox.window.atReadTripDraft = function () { return { tripType: 'overnight', durationDays: 2 }; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    const clickFn = slot._clickHandlers['slot-click'];
    t.assert(typeof clickFn === 'function', 'the slot handler is bound at mount');

    // Simulate the wipe: the same markup is written again by another render
    // path, so the slot's children (and every listener on them) are new.
    slot.innerHTML = slot.innerHTML;
    t.assert(typeof slot._clickHandlers['slot-click'] === 'function',
      'the slot handler is the same node, so the wipe cannot remove it');

    // The DIALOG is not this widget's any more: js/camp-checklist.mjs owns it,
    // and the widget only presses the seam — carrying the button it was pressed
    // from, so the module can hand focus back on close.
    const opened = [];
    sb.sandbox.window.CampChecklist = {
      open: function (opts) { opened.push(opts || {}); return true; },
    };
    const ev = {
      target: {
        id: 'pwBtnCampChecklist',
        closest: function (sel) { return sel === '#pwBtnCampChecklist' ? { id: 'pwBtnCampChecklist' } : null; },
      },
      stopPropagation: function () {},
    };
    clickFn(ev);
    t.assert(opened.length === 1,
      'the Camp Checklist button opens the SHARED checklist after the wipe (got ' + opened.length + ')');
    t.assert(!!opened[0].trigger && opened[0].trigger.id === 'pwBtnCampChecklist',
      'and hands the module the trigger, so focus returns to the button');
    t.assert(appended.length === 0,
      'the widget builds no dialog of its own (the module does)');

    // Re-mounting must not stack a second handler on the same slot.
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(slot._clickHandlers['slot-click'] === clickFn,
      're-mount keeps the one handler (no stacked listeners)');
  });

  await tester.group('the camp dialog lives in js/camp-checklist.mjs, not in this widget', (t) => {
    // The dialog used to exist HERE — items, night tabs, storage, its own
    // <style> block, its own Escape handler — and again in PitchFullWidget, and
    // a third time (as CSS) in PitchGuidePanel. Three copies is how a fix misses
    // the copy the reader is looking at, which is why this button was reported
    // dead three separate times. ONE module owns it now, and this widget owns
    // nothing but the press.
    t.assert(mjsSrc.indexOf('cc-modal-container') === -1 && mjsSrc.indexOf('cc-modal-css') === -1,
      'this widget builds no dialog container and injects no stylesheet');
    t.assert(mjsSrc.indexOf('.cc-modal-backdrop') === -1,
      'and no .cc-* rules ride its <style> block (the module injects its own)');
    t.assert(/window\.CampChecklist/.test(mjsSrc),
      'it reaches the one implementation through the documented bridge');

    // Behaviour: no seam on the page → a no-op, never a throw; with the seam →
    // exactly one press, carrying the trigger.
    const calls = [];
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    sb.sandbox.window.atReadTripDraft = function () { return { tripType: 'overnight', durationDays: 2 }; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    const clickFn = slot._clickHandlers['slot-click'];
    const ccClick = function () {
      return {
        target: {
          id: 'pwBtnCampChecklist',
          closest: function (sel) { return sel === '#pwBtnCampChecklist' ? { id: 'pwBtnCampChecklist' } : null; },
        },
        stopPropagation: function () {},
      };
    };
    clickFn(ccClick());
    t.assert(calls.length === 0, 'with no module on the page the press is a no-op, not a crash');
    sb.sandbox.window.CampChecklist = { open: function (o) { calls.push(o || {}); return true; } };
    clickFn(ccClick());
    t.assert(calls.length === 1, 'the press opens the shared checklist (got ' + calls.length + ')');
    t.assert(calls[0].trigger && calls[0].trigger.id === 'pwBtnCampChecklist',
      'and the module is handed the trigger to restore focus to');
  });

  await tester.group('demo/API-key strategy: missing weather key labels badge Demo data + CTA', (t) => {
    const sb = buildSandbox({
      pluginKeyAvailability: { computeStatus: function () { return { available: false }; } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(slot._innerHTML.indexOf('class="plugin-demo-badge"') !== -1 &&
             slot._innerHTML.indexOf('plugin-demo-badge-icon') !== -1 &&
             slot._innerHTML.indexOf('> DEMO</span>') !== -1,
      'badge is the canonical ⚠️ DEMO .plugin-demo-badge capsule');
    t.assert(slot._innerHTML.indexOf('role="button"') !== -1 &&
             slot._innerHTML.indexOf('aria-label="DEMO — add API key"') !== -1,
      'Demo badge is a keyboard-accessible API-key CTA');
    t.assert(slot._innerHTML.indexOf('<div class="pw-score-ring">') === -1,
      'no fabricated score is rendered without live weather');
    t.assert(slot._innerHTML.indexOf('Lake Serene Shore') === -1,
      'no fabricated campsite is rendered without live weather');
  });

  await tester.group('demo/API-key strategy: no live data without key status → Demo data (non-CTA)', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    // User request: 'Limited data' reads as demo data — the unavailable
    // state now shares the same 'Demo data' badge copy as the key-missing
    // state (the states still differ by CTA behavior, not label).
    t.assert(slot._innerHTML.indexOf('Live pitch conditions unavailable') !== -1,
      'no-data title explains why the pitch score is unavailable');
    t.assert(slot._innerHTML.indexOf('Connect live weather data') !== -1,
      'no-data body explains the required source');
    t.assert(slot._innerHTML.indexOf('No data') !== -1 && slot._innerHTML.indexOf('DEMO') === -1,
      'a data gap reads No data — never the DEMO capsule (user request 2026-11-25)');
    t.assert(slot._innerHTML.indexOf('<div class="pw-score-ring">') === -1,
      'no score ring is rendered without live weather');
    t.assert(slot._innerHTML.indexOf('Lake Serene Shore') === -1,
      'no fabricated campsite is rendered without live weather');
  });

  await tester.group('demo/API-key strategy: live weather keeps the grade badge', (t) => {
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(slot._innerHTML.indexOf('class="plugin-demo-badge"') === -1,
      'live weather keeps the grade badge (not the demo capsule)');
    t.assert(slot._innerHTML.indexOf('Excellent') !== -1,
      'calm live conditions render the Excellent grade');
  });

  await tester.group('day scrubber is scoped to the trip window (1-day trip shows 1 day)', (t) => {
    // User report: "Pitch widget shows multiple days but the trip is only a
    // 1 day trip." The day scrubber must only offer forecast days inside
    // the trip's range, using the SAME canonical calendar-day window the
    // Trip Score uses (atTripWindowDays: duration = max(1,
    // round(durationDays)), aligned to local midnight of the start date).
    // Local-midnight day dt so the window math is TZ-agnostic.
    const dayBase = function (dayOffset) {
      return new Date(2026, 7, 20 + dayOffset, 0, 0, 0).getTime() / 1000;
    };
    const mkDay = function (offset, wind) {
      return {
        dt: dayBase(offset),
        start: { temp: 20, wind: wind || 8, windDeg: 90, rain: 5 },
        peak: { temp: 24, wind: (wind || 8) + 2, windDeg: 100, rain: 5 },
      };
    };
    // Canonical window seam (mirrors ActiveTripView.atTripWindowDays):
    // calendar-day window [local midnight of start, +duration days).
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

    // (a) 1-day trip → exactly one scrubber day (Day 1 only).
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Test', startDate: '2026-08-20T08:00', durationDays: 1 }) },
      weatherService: { getWeatherData: function () {
        return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 }, days: [mkDay(0), mkDay(1), mkDay(2)] };
      } }
    });
    sb.sandbox.window.atTripWindowDays = mkWindowDays;
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    const dayButtons = (slot._innerHTML.match(/data-wt-day="/g) || []).length;
    t.assert(dayButtons === 1,
      '1-day trip renders exactly 1 scrubber day (got ' + dayButtons + ')');
    t.assert(slot._innerHTML.indexOf('data-wt-day="2"') === -1,
      'no Day 2 button for a 1-day trip');

    // (b) 2-day trip → two scrubber days.
    const sb2 = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Test', startDate: '2026-08-20T08:00', durationDays: 2 }) },
      weatherService: { getWeatherData: function () {
        return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 }, days: [mkDay(0), mkDay(1), mkDay(2)] };
      } }
    });
    sb2.sandbox.window.atTripWindowDays = mkWindowDays;
    vm.runInContext(stripEsm(baseWidgetSrc), sb2.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountPitchWidget(slot2);
    const dayButtons2 = (slot2._innerHTML.match(/data-wt-day="/g) || []).length;
    t.assert(dayButtons2 === 2,
      '2-day trip renders 2 scrubber days (got ' + dayButtons2 + ')');

    // (c) No start date (or seam missing) → legacy all-days behavior.
    const sb3 = buildSandbox({
      weatherService: { getWeatherData: function () {
        return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 }, days: [mkDay(0), mkDay(1), mkDay(2)] };
      } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb3.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb3.sandbox);
    const slot3 = buildMockSlot();
    sb3.sandbox.window.mountPitchWidget(slot3);
    const dayButtons3 = (slot3._innerHTML.match(/data-wt-day="/g) || []).length;
    t.assert(dayButtons3 === 3,
      'no start date: all forecast days render (legacy, got ' + dayButtons3 + ')');
  });

  await tester.group('celestial plugin OFF: moon data not fetched for the pitch card', (t) => {
    // User request (extended gate): moon illumination is celestial-owned —
    // with the celestial plugin disabled the pitch card must not call
    // atComputeLunarPhase, even though the computation is on window.
    const calls = [];
    const sb = buildSandbox({
      storage: { 'plugin_celestial': 'false' },
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 18, rain: 5 } }; } }
    });
    sb.sandbox.window.atComputeLunarPhase = function () { calls.push('moon'); return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(calls.length === 0, 'atComputeLunarPhase NOT called when the celestial plugin is off');

    // Plugin on → the moon factor is fetched for the sleep-quality score.
    const calls2 = [];
    const sb2 = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 18, rain: 5 } }; } }
    });
    sb2.sandbox.window.atComputeLunarPhase = function () { calls2.push('moon'); return { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb2.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountPitchWidget(slot2);
    t.assert(calls2.length > 0, 'atComputeLunarPhase called when the celestial plugin is on');
  });

  await tester.group('Spanish locale reaches the card markup', (t) => {
    const esDict = {
      'widget.pitch.day': 'Día {n}',
      'widget.pitch.daysAria': 'Días del viaje',
      'widget.pitch.grade.excellent': 'Excelente',
      'widget.pitch.windLight': 'Ligero',
      'widget.pitch.fullGuide': 'Guía completa',
    };
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Test', startDate: '2026-08-20T08:00', durationDays: 1 }) },
      weatherService: { getWeatherData: function () {
        return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 }, days: [{ current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }] };
      } }
    });
    sb.sandbox.window.globalT = function (k) { return esDict[k]; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(slot._innerHTML.indexOf('Días del viaje') !== -1, 'day scrubber aria-label localized');
    t.assert(slot._innerHTML.indexOf('Guía completa') !== -1, 'Full Guide CTA localized');
    // SIMPLIFIED 2026-11-20 (user request: "only show the important
    // elements"): the wind-intensity pill restated the wind chip beside it, so
    // it is gone — the chip states the figure and the localized grade badge
    // below still names the score.
    t.assert(slot._innerHTML.indexOf('pw-wind-badge') === -1 && slot._innerHTML.indexOf('pw-cond-chip') !== -1,
      'one wind statement: the chip, not a duplicate intensity badge');
    t.assert(slot._innerHTML.indexOf('Excelente') !== -1, 'grade badge localized');
  });

  await tester.group('compact card routes through atWxService (never a stomped legacy seam)', (t) => {
    let legacyReads = 0;
    let bridgeReads = 0;
    const bridge = { getWeatherData: function () { bridgeReads++; return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 }, days: [] }; } };
    const sb = buildSandbox({
      // A legacy mock-serving service left on the seam must NOT be read.
      weatherService: { getWeatherData: function () { legacyReads++; return { current: { wind: 50, windDeg: 90, temp: 1, rain: 0 }, days: [] }; } }
    });
    sb.sandbox.window.atWxService = function () { return bridge; };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(legacyReads === 0, 'stomped legacy seam on __tdWeatherService never read');
    t.assert(bridgeReads > 0, 'atWxService bridge serves the card');
    t.assert(slot._innerHTML.indexOf('Excellent') !== -1, 'live bridge conditions drive the grade (not mock wind 50)');
  });

  await tester.group('day scrubber applies each day\u2019s own moon (parity with the full panel)', (t) => {
    const moonSeen = [];
    const sb = buildSandbox({
      storage: { 'td_shell_designer_draft': JSON.stringify({ origin: 'Test', startDate: '2026-08-20T08:00', durationDays: 2 }) },
      weatherService: { getWeatherData: function () {
        return {
          current: { wind: 8, windDeg: 90, temp: 20, rain: 5 },
          days: [
            { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } },
            { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }
          ]
        };
      } }
    });
    sb.sandbox.window.atComputeLunarPhase = function (d) {
      const iso = (d && d.startDate) || '';
      moonSeen.push(iso);
      return iso.indexOf('2026-08-20') !== -1
        ? { phaseName: 'Full Moon', illumination: 98, fraction: 0.5 }
        : { phaseName: 'New Moon', illumination: 5, fraction: 0 };
    };
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    // User request: the day tabs carry NO dot. The per-day score travels on the
    // tab itself (data-wt-score + a labelled tooltip), which is the same number
    // the dot's colour came from — so this reads the score, not a colour.
    const dayScores = [];
    const re = /data-wt-score="(\d+)"/g;
    let m;
    while ((m = re.exec(slot._innerHTML)) !== null) dayScores.push(Number(m[1]));
    t.assert(moonSeen.length >= 2, 'lunar seam consulted per itinerary day');
    t.assert(slot._innerHTML.indexOf('day-dot') === -1,
      'the day tabs render NO day dot (user request)');
    t.assert(dayScores.length === 2, 'one scored tab per itinerary day (got ' + JSON.stringify(dayScores) + ')');
    t.assert(dayScores[0] >= 80 && dayScores[1] >= 80,
      'both days score strong for this fixture (got ' + JSON.stringify(dayScores) + ')');
    t.assert(/title="Pitch score \d+\/100"/.test(slot._innerHTML),
      'and the score is stated on the tab tooltip (what the dot only implied)');
  });

  await tester.group('camp-hour parity: grades the sunset+30\' slot, not the hot daytime peak', (t) => {
    // User reports (heat double-counted, surfaces disagreeing): the compact
    // card must grade the NIGHT you pitch — the hourly row nearest sunset +
    // 30' — never the 38° afternoon peak. The full modal and the trip-score
    // blend already use this rule; the compact card must agree with them.
    const at = function (h, m) { return new Date(2026, 7, 20, h, m || 0).getTime() / 1000; };
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () {
        return {
          current: { wind: 8, windDeg: 90, temp: 38, rain: 5 },
          days: [{
            dt: at(0, 0),
            current: { wind: 8, windDeg: 90, temp: 38, rain: 5 },
            peak: { temp: 38, wind: 8, windDeg: 90, rain: 5 },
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
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    const re = /data-wt-score="(\d+)"/g;
    let m; const scores = [];
    while ((m = re.exec(slot._innerHTML)) !== null) scores.push(Number(m[1]));
    t.assert(scores.length === 1, 'one scored day tab found (got ' + JSON.stringify(scores) + ')');
    t.assert(scores[0] >= 80,
      'cool 20:00 camp slot (18°) scores in the strong band (got ' + JSON.stringify(scores) + ')');
  });

  await tester.group('no hourly coverage: daily summary fallback keeps the heat rung', (t) => {
    // Payloads without hourly rows keep the legacy behavior — the peak temp
    // is graded (heat rung applies). Mirrors the blend's fallback.
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () {
        return {
          current: { wind: 8, windDeg: 90, temp: 38, rain: 5 },
          days: [{
            current: { wind: 8, windDeg: 90, temp: 38, rain: 5 },
            peak: { temp: 38, wind: 8, windDeg: 90, rain: 5 }
          }]
        };
      } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    const re = /data-wt-score="(\d+)"/g;
    let m; const scores = [];
    while ((m = re.exec(slot._innerHTML)) !== null) scores.push(Number(m[1]));
    t.assert(scores[0] >= 55 && scores[0] < 80,
      'no hourly rows: 38° peak still heat-dings to the amber band (got ' + JSON.stringify(scores) + ')');
  });

  await tester.group('no duplicate collapse toggle in the header (WAM menu owns Collapse/Expand)', (t) => {
    // User request: the pitch card rendered BOTH the BaseWidget collapse
    // chevron (.widget-actions .widget-collapse-toggle) AND the WAM ⋯ menu
    // toggle — duplicated chrome. The chevron must be gone from this widget
    // only; the ⋯ menu keeps the Collapse/Expand action.
    const src = mjsSrc;
    t.assert(/collapsible\s*:\s*true/.test(src) === false,
      'no collapsible:true option in the BaseWidget.header call (chevron not injected)');
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(slot._innerHTML.indexOf('widget-collapse-toggle') === -1,
      'mounted header renders NO .widget-collapse-toggle');
    t.assert(slot._innerHTML.indexOf('w-title') > -1 && slot._innerHTML.indexOf('Pitch Guide') > -1,
      'header title still renders');
    t.assert(slot._innerHTML.indexOf('widget-action-btn') === -1,
      'no widget-action-btn chrome remains in the pitch card');
  });

  await tester.group('camp checklist dialog lives in the widget-dialog z-band', (t) => {
    // User report: the Camp Checklist button "shows nothing". The dialog is
    // mounted on <body> and shipped at z-index 9999 — BELOW the full-screen
    // loader (10000) and the whole shared-modal stack (100040+), so anything
    // of those painted over it and swallowed its clicks. It rides the named
    // --z-camp-modal band now (declared in the z-ladder in
    // src/styles/styles/_overrides.css), and PitchGuidePanel.css — the
    // panel-side copy of the same rule — must state the same value.
    // The rule lives in the ONE module now, and the dialog is a <dialog> opened
    // with showModal() — the TOP LAYER, where no z-index can bury it. The band
    // is the fallback for a host without showModal, not the mechanism.
    const moduleSrc = fs.readFileSync(
      require('path').join(__dirname, '..', '..', '..', 'js', 'camp-checklist.mjs'), 'utf8');
    t.assert(/z-index:var\(--z-camp-modal,100039\)/.test(moduleSrc),
      'the shared module states the camp-modal band');
    t.assert(!/z-index:9999/.test(moduleSrc), 'and no raw 9999 that sat under the loader');
    t.assert(/showModal/.test(moduleSrc),
      'and opens in the top layer, where no band can bury it');
    const overridesSrc = fs.readFileSync(
      require('path').join(__dirname, '..', '..', 'styles', 'styles', '_overrides.css'), 'utf8');
    t.assert(/--z-camp-modal:\s*100039;/.test(overridesSrc),
      'the band is declared once in the z-ladder (_overrides.css)');
    const panelCss = fs.readFileSync(
      require('path').join(__dirname, '..', '..', 'panels', 'PitchGuidePanel.css'), 'utf8');
    t.assert(panelCss.indexOf('.cc-modal-backdrop') === -1,
      'and no surface keeps a second copy of the dialog\u2019s rules');
  });

  await tester.group('camp checklist opens at most one body dialog', (t) => {
    // Both PitchWidget and PitchFullWidget mount #cc-modal-container on
    // <body>. A second open without clearing the first stacked a duplicate
    // container (duplicate ids + a second Escape handler), so closing one
    // left the other covering the page — which still read as "nothing
    // happens" after the first dialog was dismissed. Each open must drop any
    // prior container first.
    const moduleSrc = fs.readFileSync(
      require('path').join(__dirname, '..', '..', '..', 'js', 'camp-checklist.mjs'), 'utf8');
    t.assert(/if \(_dlg\) \{/.test(moduleSrc), 'the module refuses a second dialog');
    t.assert(/export function close\(\)/.test(moduleSrc) && /_cleanup\(\)/.test(moduleSrc),
      'and owns closing the one it opened');
    t.assert(mjsSrc.indexOf('cc-modal-container') === -1,
      'PitchWidget builds no container of its own');
    const fullSrc = fs.readFileSync(path.join(WIDGET_DIR, 'PitchFullWidget.mjs'), 'utf8');
    t.assert(fullSrc.indexOf('cc-modal-container') === -1,
      'nor does PitchFullWidget');
  });

  await tester.group('pitch is pro-tier: the AT slot gate reads user_tier', (t) => {
    // Diagnosis for the hidden Camp Checklist button: pitch is tier:"pro" in
    // PluginCatalog.generated, globalIsPluginEnabled fails closed unless
    // globalGetUserTier() === 'pro', and that getter reads localStorage
    // user_tier — NOT the bare `tier` key a wrong preferences payload used
    // to write. atSlotPluginHidden('slot-pitch-at') then sets the slot to
    // display:none, so #pwBtnCampChecklist has a [0,0] box and a trusted
    // click lands nowhere. The e2e harness must seed user_tier so a pro
    // fixture unlocks the slot.
    const catalogSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', 'components', 'PluginCatalog.generated.html'), 'utf8');
    t.assert(/\{\s*id:\s*"pitch"[\s\S]{0,400}?tier:\s*"pro"/.test(catalogSrc),
      'pitch remains a pro-tier plugin in the generated catalog');
    const pmSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', 'components', 'PluginsManager.html'), 'utf8');
    t.assert(/localStorage\.getItem\(['"]user_tier['"]\)/.test(pmSrc),
      'globalGetUserTier reads localStorage user_tier');
    const atSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', 'views', 'ActiveTripView.mjs'), 'utf8');
    t.assert(/slotId === ['"]slot-pitch-at['"]/.test(atSrc)
      && /!atIsPluginEnabled\(['"]pitch['"]\)/.test(atSrc),
      'atSlotPluginHidden gates slot-pitch-at on the pitch plugin');
    const harnessSrc = fs.readFileSync(
      path.join(__dirname, '..', '..', '..', 'e2e', 'harness.mjs'), 'utf8');
    t.assert(/user_tier:\s*['"]pro['"]/.test(harnessSrc),
      'e2e harness preferences seed user_tier=pro (the key the gate reads)');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({
      weatherService: { getWeatherData: function () { return { current: { wind: 8, windDeg: 90, temp: 20, rain: 5 } }; } }
    });
    vm.runInContext(stripEsm(baseWidgetSrc), sb.sandbox);
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountPitchWidget(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountPitchWidget(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
