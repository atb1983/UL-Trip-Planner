/**
 * TripElevationPicker.tests.js — canonical trip elevation-gain picker.
 * =====================================================================
 * Covers:
 *   1. Source is include-pipeline safe (no imports/exports) and publishes
 *      the three-window contract.
 *   2. Pure helpers — preset catalog (general + activity-aware), formatting.
 *   3. getHtml — prefixed ids, 2-col preset grid, 0 m floor, 50 m step,
 *      Cancel/Confirm footer, hideFooter opt.
 *   4. init — preset click, slider input, cancel/confirm, the METRES API
 *      boundary (incl. 0 being a real answer, not "unset"), destroy.
 *
 * The mock DOM is the TripDistancePicker harness verbatim, so both pickers
 * are exercised by the same contract — which is the point: they sit in the
 * same Details grid and must behave the same way.
 *
 * Run: node src/components/TripElevationPicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripElevationPicker.mjs'), 'utf8');

function makeMockNode(doc, fingerprint) {
  const html = doc._html || '';
  const fpIdx = html.indexOf(fingerprint);
  const _attrs = {};
  if (fpIdx !== -1) {
    const tagEnd = html.indexOf('>', fpIdx);
    if (tagEnd !== -1) {
      const openTag = html.substring(fpIdx, tagEnd);
      const attrRe = /([a-z0-9-]+)\s*=\s*["']([^"']*)["']/gi;
      let am;
      while ((am = attrRe.exec(openTag)) !== null) _attrs[am[1].toLowerCase()] = am[2];
    }
  }
  return {
    _attrs,
    _text: '',
    _value: '',
    _clickHandlers: {},
    _style: { setProperty(n, v) { this[n] = v; } },
    dataset: {},
    addEventListener(type, fn) {
      if (!this._clickHandlers[type]) this._clickHandlers[type] = [];
      this._clickHandlers[type].push(fn);
    },
    setAttribute(n, v) { this._attrs[n] = String(v); },
    getAttribute(n) { return this._attrs[n] || null; },
    removeAttribute(n) { delete this._attrs[n]; },
    set innerHTML(v) { this._text = String(v); },
    get innerHTML() { return this._text; },
    set textContent(v) { this._text = String(v); },
    get textContent() { return this._text; },
    set value(v) { this._value = String(v); },
    get value() { return this._value; },
    get style() { return this._style; },
    classList: {
      _set: {},
      add(c) { this._set[c] = true; },
      remove(c) { delete this._set[c]; },
      toggle(c, on) { const e = (on !== undefined) ? !!on : !this._set[c]; if (e) this._set[c] = true; else delete this._set[c]; return e; },
      contains(c) { return !!this._set[c]; },
    },
    getBoundingClientRect() { return { left: 0, width: 100, top: 0, height: 100 }; },
    scrollIntoView() {},
    closest() { return null; },
    querySelector() { return null; },
  };
}

function makeMockNodeFromTag(doc, openTag, key) {
  const _attrs = {};
  const attrRe = /([a-z0-9-]+)\s*=\s*["']([^"']*)["']/gi;
  let am;
  while ((am = attrRe.exec(openTag)) !== null) _attrs[am[1].toLowerCase()] = am[2];
  const node = makeMockNode(doc, key);
  node._attrs = _attrs;
  if (_attrs.class) {
    _attrs.class.split(/\s+/).forEach((c) => { if (c) node.classList._set[c] = true; });
  }
  return node;
}

function buildSandbox(html) {
  const doc = {
    _html: html,
    _cache: {},
    _events: {},
    addEventListener(type, fn) {
      if (!this._events[type]) this._events[type] = [];
      this._events[type].push(fn);
    },
    getElementById(id) {
      const fp = 'id="' + id + '"';
      if (this._html.indexOf(fp) === -1) return null;
      if (this._cache[fp]) return this._cache[fp];
      const node = makeMockNode(this, fp);
      this._cache[fp] = node;
      return node;
    },
    querySelectorAll(selector) {
      const m = /^#([a-z0-9-]+)\s+\.([a-z0-9-]+)$/.exec(selector);
      if (!m) return [];
      const rootFp = 'id="' + m[1] + '"';
      const ridx = this._html.indexOf(rootFp);
      if (ridx === -1) return [];
      const cls = m[2];
      const out = [];
      const re = /class="([^"]*)"/g;
      let cm;
      while ((cm = re.exec(this._html)) !== null) {
        if (cm.index < ridx) continue;
        const classes = cm[1].split(/\s+/);
        if (classes.indexOf(cls) === -1) continue;
        const tagStart = this._html.lastIndexOf('<', cm.index);
        const tagEnd = this._html.indexOf('>', cm.index);
        if (tagStart === -1 || tagEnd === -1) continue;
        const openTag = this._html.substring(tagStart, tagEnd + 1);
        const key = '__node_' + cm.index;
        if (this._cache[key]) out.push(this._cache[key]);
        else {
          const n = makeMockNodeFromTag(this, openTag, key);
          this._cache[key] = n;
          out.push(n);
        }
      }
      out.forEach = Array.prototype.forEach.bind(out);
      return out;
    },
    querySelector() { return null; },
  };
  const sb = { console, setTimeout, clearTimeout, Date, document: doc, window: { document: doc } };
  vm.createContext(sb);
  return { sandbox: sb, doc };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripElevationPicker: include-pipeline safe + window contract', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripElevationPickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripElevationPicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripElevationPicker\s*=/.test(SRC), 'destroy attached to window');
    // The unit must be metres everywhere — the draft key it feeds is metres.
    t.assert(/var M_PER_FT = 0\.3048;/.test(SRC), 'the only conversion constant is metres → feet');
    t.assert(!/KM_PER_MI/.test(SRC), 'no kilometre constant leaked into the elevation picker');
  });

  await tester.group('pure helpers: terrain presets + metre formatting', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const chips = w._tripElevationChips();
    t.assert(chips.length === 6, 'general preset catalog has 6 entries (got ' + chips.length + ')');
    const ms = chips.map(c => c.m);
    t.assert(ms[0] === 0, 'the first preset is 0 m — a flat walk is a real answer');
    t.assert(chips.every(c => typeof c.icon === 'string' && c.icon.length > 0), 'every preset carries an icon');
    t.assert(chips.every(c => typeof c.sub === 'string' && c.sub.length > 0),
      'every preset names the TERRAIN it means (not a distance)');
    t.assert(/Flat/.test(chips[0].label), 'the 0 m preset reads Flat');

    // Activity-aware, like the distance picker's catalogs.
    const runChips = w._tripElevationChips('run');
    t.assert(runChips.length === 4 && runChips[0].m === 0, 'run catalog has 4 entries starting at 0');
    t.assert(runChips.every(c => c.m <= 1000), 'run catalog stays out of alpine territory');
    const cycleChips = w._tripElevationChips('cycle');
    t.assert(cycleChips.length === 4, 'cycle catalog has 4 entries (got ' + cycleChips.length + ')');

    t.assert(w._tripElevationFormat(850) === '850 m', "'850' formats as '850 m'");
    t.assert(w._tripElevationFormat(1500) === '1,500 m', 'thousands are grouped (got ' + w._tripElevationFormat(1500) + ')');
    t.assert(w._tripElevationFormat(0) === '0 m', '0 m formats as a value, not an empty string');
    t.assert(w._tripElevationFormat(NaN) === '0 m', 'NaN degrades to 0 m rather than "NaN m"');
    t.assert(w._tripElevationFormatFt(304.8) === '1,000 ft', 'feet helper rounds for display');
  });

  await tester.group('getHtml: prefixed ids, preset grid, 0 m floor, 50 m step', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;
    const html = w.globalGetTripElevationPickerHtml({ prefix: 'td-inline-elev', label: 'Elevation gain', value: 700 });

    t.assert(/id="td-inline-elev-root"/.test(html), 'root id is prefixed');
    t.assert(/id="td-inline-elev-display-val"/.test(html) && /id="td-inline-elev-display-unit"/.test(html),
      'the readout ids are prefixed');
    t.assert(/id="td-inline-elev-range"/.test(html), 'slider id is prefixed');
    t.assert(/>Elevation gain</.test(html), 'the caller-supplied label renders');
    // The floor is 0 (unlike the distance picker's 1 km): a flat trip must be
    // expressible, and clamping a genuine 0 up to 1 m would be a lie.
    t.assert(/min="0"/.test(html), 'the slider floor is 0 m, so a flat trip is representable');
    t.assert(/step="50"/.test(html), 'the slider steps in 50 m');
    t.assert(/class="telev-preset[^"]*" data-elev="0"/.test(html), 'the Flat preset renders with data-elev="0"');
    t.assert(/aria-pressed="false"/.test(html) && /aria-pressed="true"/.test(html),
      'presets ship an explicit pressed state (the 700 m one is active)');
    t.assert(/class="telev-slider[^"]*"[^>]*value="700"/.test(html), 'the slider is seeded to the passed value');
    t.assert(/id="td-inline-elev-cancel"/.test(html) && /id="td-inline-elev-confirm"/.test(html),
      'Cancel / Confirm footer renders');
    t.assert(!/telev-footer/.test(w.globalGetTripElevationPickerHtml({ prefix: 'p', hideFooter: true })),
      'hideFooter drops the footer');
  });

  await tester.group('init: presets, slider, Confirm, and the METRES boundary', (t) => {
    const sb0 = buildSandbox('');
    vm.runInContext(SRC, sb0.sandbox);
    const html = sb0.sandbox.window.globalGetTripElevationPickerHtml({ prefix: 'p', value: 300 });

    const sb = buildSandbox(html);
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;
    const confirmed = [];
    let cancelled = 0;
    const api = w.globalInitTripElevationPicker('p', {
      onChange() {},
      onConfirm(m) { confirmed.push(m); },
      onCancel() { cancelled++; },
    }, { initial: 300 });

    t.assert(api.getValue() === 300, 'the API answers METRES (got ' + api.getValue() + ')');

    // A preset click lands in metres.
    const presets = sb.doc.querySelectorAll('#p-root .telev-preset');
    t.assert(presets.length > 0, 'the preset grid resolved (got ' + presets.length + ')');
    presets[0]._clickHandlers.click.forEach(fn => fn());
    t.assert(api.getValue() === 0, 'the Flat preset sets 0 m, and 0 survives as a value (got ' + api.getValue() + ')');

    const range = sb.doc.getElementById('p-range');
    range._clickHandlers.input.forEach(fn => fn({ target: range }));
    t.assert(range.value === '0', 'the slider renders the chosen value');

    // setValue clamps + snaps to the 50 m step, and 0 is NOT treated as unset.
    api.setValue(700);
    t.assert(api.getValue() === 700, 'setValue(700) rounds to 700');
    api.setValue(730);
    t.assert(api.getValue() === 700 || api.getValue() === 750,
      'a value between steps snaps to one of them (got ' + api.getValue() + ')');
    api.setValue(0);
    t.assert(api.getValue() === 0, 'setValue(0) is a real answer, not "unset"');
    api.setValue(-500);
    t.assert(api.getValue() === 0, 'a negative gain clamps to the 0 m floor (got ' + api.getValue() + ')');
    api.setValue(NaN);
    t.assert(api.getValue() === 0, 'NaN degrades to 0 rather than poisoning the range input');

    // Confirm hands back metres; Cancel is inert on the value.
    api.setValue(1500);
    sb.doc.getElementById('p-confirm')._clickHandlers.click.forEach(fn => fn());
    t.assert(confirmed.length === 1 && confirmed[0] === 1500,
      'Confirm hands back metres (got ' + JSON.stringify(confirmed) + ')');
    sb.doc.getElementById('p-cancel')._clickHandlers.click.forEach(fn => fn());
    t.assert(cancelled === 1, 'Cancel fires the callback');
    t.assert(api.getValue() === 1500, 'Cancel does not mutate the value it was showing');

    // onChange fires on movement but NOT on a programmatic setValue.
    const sb2 = buildSandbox(html);
    vm.runInContext(SRC, sb2.sandbox);
    const changes = [];
    const api2 = sb2.sandbox.window.globalInitTripElevationPicker('p', {
      onChange(m) { changes.push(m); },
      onConfirm() {}, onCancel() {},
    }, { initial: 0 });
    sb2.doc.querySelectorAll('#p-root .telev-preset')[3]._clickHandlers.click.forEach(fn => fn());
    t.assert(changes.length === 1, 'a preset click emits onChange once (got ' + changes.length + ')');
    api2.setValue(200);
    t.assert(changes.length === 1, 'a programmatic setValue is silent — it is not a user edit');

    api.destroy();
    t.assert(true, 'destroy runs without throwing');
  });

  const ok = tester.report();
  process.exitCode = ok ? 0 : 1;
}

runTests();