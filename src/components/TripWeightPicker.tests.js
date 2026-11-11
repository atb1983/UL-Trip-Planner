/**
 * TripWeightPicker.tests.js — canonical trip pack weight picker.
 * =====================================================================
 * Covers:
 *   1. Pure helpers — preset catalog, kg/lb conversion, formatting.
 *   2. getHtml — prefixed ids, 2-col preset grid (icon/label/sub),
 *      slider, unit resolved from Preferences, Cancel/Confirm footer.
 *   3. init — preset click, slider input, cancel/confirm,
 *      setValue/getValue kg API, destroy.
 *   4. unit-from-Preferences — NO inline toggle (user request); the
 *      display unit resolves from Storage.agm.getWeightUnit / pref_unit
 *      ('g'|'oz'), with trip mode mapping oz→lb / g→kg.
 *
 * Run: node src/components/TripWeightPicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripWeightPicker.mjs'), 'utf8');

// ─── Mock DOM (same harness as TripDistancePicker.tests.js) ───────────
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

  await tester.group('TripWeightPicker: source is include-pipeline safe (no imports/exports)', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripWeightPickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripWeightPicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripWeightPicker\s*=/.test(SRC), 'destroy attached to window');
  });

  await tester.group('pure helpers: preset catalog + kg/lb conversion', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const chips = w._tripWeightChips();
    t.assert(chips.length === 6, 'preset catalog has 6 entries (got ' + chips.length + ')');
    const labels = chips.map(c => c.label);
    ['UL Daypack', 'Lightweight', 'Standard', 'Heavy', 'Expedition', 'Hauler'].forEach((l) => {
      t.assert(labels.indexOf(l) !== -1, 'preset "' + l + '" present');
    });
    const ul = chips.filter(c => c.label === 'UL Daypack')[0];
    t.assert(ul.kg === 5 && ul.icon === '🎒' && ul.subLb === '11 lb',
      'UL Daypack preset = 5 kg with 🎒 + 11 lb sub');

    const conv = w._tripWeightConvert;
    t.assert(Math.abs(conv(10, 'kg', 'lb') - 22) < 0.1, '10 kg ≈ 22 lb (got ' + conv(10, 'kg', 'lb') + ')');
    t.assert(Math.abs(conv(22, 'lb', 'kg') - 10) < 0.1, '22 lb ≈ 10 kg');
    t.assert(conv(5, 'kg', 'kg') === 5, 'same-unit no-op');

    const fmt = w._tripWeightFormat;
    t.assert(fmt(12, 'kg') === '12 kg', '12 kg formats as "12 kg"');
    t.assert(fmt(12, 'lb') === '26.5 lb', '12 kg → "26.5 lb"');
  });

  await tester.group('getHtml: prefixed ids, preset grid, slider, unit from Preferences, footer', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const html = w.globalGetTripWeightPickerHtml({ prefix: 'twt', label: 'Pack Weight', value: 10 });
    t.assert(html.indexOf('id="twt-root"') !== -1, 'root id prefixed');
    t.assert((html.match(/data-weight="/g) || []).length === 6, '6 preset buttons in the grid');
    t.assert(html.indexOf('class="twt-ico"') !== -1 && html.indexOf('class="twt-sub"') !== -1,
      'preset cards carry icon + sub');
    t.assert(html.indexOf('id="twt-range"') !== -1, 'slider present');
    t.assert(html.indexOf('twt-unit-toggle') === -1, 'no inline unit toggle (Preferences only)');
    t.assert(html.indexOf('id="twt-display-unit">kg<') !== -1, 'default display unit resolves to kg (no pref set)');
    t.assert(html.indexOf('id="twt-cancel"') !== -1 && html.indexOf('id="twt-confirm"') !== -1,
      'Cancel/Confirm footer present');

    // hideFooter + min opts (inline-host contract — used by the Trip
    // Designer Details mount: footer hidden, onChange authoritative).
    const inline = w.globalGetTripWeightPickerHtml({ prefix: 'twt-in', min: 0, hideFooter: true });
    t.assert(inline.indexOf('twt-footer') === -1, 'hideFooter omits the Cancel/Confirm footer');
    t.assert(inline.indexOf('min="0"') !== -1, 'min: 0 lowers the slider floor to 0');
  });

  await tester.group('init: presets, slider, unit toggle, cancel/confirm, kg API', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripWeightPickerHtml({ prefix: 'tw', label: 'Pack Weight', value: 10 });
    const changes = [];
    const confirms = [];
    let cancelled = false;
    const api = w.globalInitTripWeightPicker('tw', {
      onChange: (kg) => changes.push(kg),
      onConfirm: (kg) => confirms.push(kg),
      onCancel: () => { cancelled = true; },
    }, { initial: 10 });

    // (a) Initial 10 kg.
    t.assert(api.getValue() === 10, 'init 10 kg (got ' + api.getValue() + ')');

    // (b) Preset click (Expedition = 25 kg).
    const presets = sb.doc.querySelectorAll('#tw-root .twt-preset');
    const exp = presets.filter((n) => n.getAttribute('data-weight') === '25')[0];
    t.assert(!!exp, 'Expedition preset node resolvable');
    exp._clickHandlers.click[0]({});
    t.assert(api.getValue() === 25, 'Expedition → 25 kg (got ' + api.getValue() + ')');
    t.assert(changes[changes.length - 1] === 25, 'onChange emits 25 kg');

    // (c) Slider input.
    const rangeEl = sb.doc.getElementById('tw-range');
    rangeEl.value = '12';
    (rangeEl._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === 12, 'slider 12 → 12 kg (got ' + api.getValue() + ')');

    // (d) removed: the inline kg/lb unit toggle no longer exists — units
    // come from Preferences only (unit-from-Preferences group below).

    // (e) Confirm emits kg.
    const confirmBtn = sb.doc.getElementById('tw-confirm');
    confirmBtn._clickHandlers.click[0]({});
    t.assert(confirms.length === 1 && confirms[0] === 12, 'Confirm emits onConfirm(12 kg)');

    // (f) Cancel emits onCancel.
    const cancelBtn = sb.doc.getElementById('tw-cancel');
    cancelBtn._clickHandlers.click[0]({});
    t.assert(cancelled, 'Cancel triggers onCancel');

    // (g) setValue clamps to the min (default 1).
    api.setValue(0);
    t.assert(api.getValue() === 1, 'setValue(0) clamps to min 1 kg');

    // (g2) min: 0 lets setValue(0) represent an unset goal (Details mount).
    const api0 = sb.sandbox.window.globalInitTripWeightPicker('twt-min0', {}, { initial: 10, min: 0 });
    api0.setValue(0);
    t.assert(api0.getValue() === 0, 'setValue(0) with min 0 → 0 kg');
    api0.destroy();

    // (h) destroy cleans the instance registry.
    api.destroy();
    t.assert(true, 'destroy runs without throwing');
  });

  await tester.group('gear mode (unitSystem "g"): g/oz, no presets, min/max for small items', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    // getHtml: no presets, no inline unit toggle, slider 0–10000 g, footer hidden.
    const html = w.globalGetTripWeightPickerHtml({ prefix: 'gw', unitSystem: 'g', unit: 'g', value: 200, hideFooter: true });
    t.assert((html.match(/data-weight="/g) || []).length === 0, 'gear mode renders NO preset chips');
    t.assert(html.indexOf('twt-unit-toggle') === -1, 'gear mode has NO inline unit toggle (Preferences only)');
    t.assert(html.indexOf('id="gw-display-unit">g<') !== -1, 'explicit unit g renders the g display unit');
    t.assert(html.indexOf('min="0"') !== -1 && html.indexOf('max="10000"') !== -1,
      'slider 0–10000 g so small items are reachable');
    t.assert(html.indexOf('value="200"') !== -1, '200 g initial value in the hero readout (typable input)');
    t.assert(html.indexOf('id="gw-display-val"') !== -1 && html.indexOf('inputmode="decimal"') !== -1,
      'hero readout is a typable decimal input (user request: type the number)');
    t.assert(html.indexOf('twt-footer') === -1, 'hideFooter omits the footer');
    // − / + steppers (user request): fine-tune buttons flank the readout by
    // default and can be opted out.
    t.assert(html.indexOf('id="gw-step-minus"') !== -1 && html.indexOf('id="gw-step-plus"') !== -1,
      'steppers render by default (minus + plus flank the readout)');
    const noSteps = w.globalGetTripWeightPickerHtml({ prefix: 'gw0', unitSystem: 'g', unit: 'g', value: 200, hideFooter: true, steppers: false });
    t.assert(noSteps.indexOf('twt-step') === -1, 'steppers:false omits the − / + buttons');

    // init: small-item values + onChange emits GRAMS.
    sb.doc._html = w.globalGetTripWeightPickerHtml({ prefix: 'gw2', unitSystem: 'g', unit: 'g', value: 200, hideFooter: true });
    const changes = [];
    const api = w.globalInitTripWeightPicker('gw2', { onChange: (g) => changes.push(g) }, { initial: 200, unitSystem: 'g', unit: 'g' });
    t.assert(api.getValue() === 200, 'gear init 200 g');
    const rangeEl = sb.doc.getElementById('gw2-range');
    rangeEl.value = '5';
    (rangeEl._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === 5, 'small item: slider 5 → 5 g (got ' + api.getValue() + ')');
    t.assert(changes[changes.length - 1] === 5, 'onChange emits 5 g');

    // Stepper nudges: − and + are FINE-TUNE — 1 g in grams mode (user
    // request: "the − and + button shouldn't jump too much") — and stay
    // clamped to [min, max].
    const minusEl = sb.doc.getElementById('gw2-step-minus');
    const plusEl = sb.doc.getElementById('gw2-step-plus');
    t.assert(minusEl && plusEl, 'stepper buttons are wired in the DOM');
    rangeEl.value = '10';
    (rangeEl._clickHandlers.input || []).forEach((fn) => fn());
    (plusEl._clickHandlers.click || []).forEach((fn) => fn());
    t.assert(api.getValue() === 11, 'plus nudges +1 g (10 → 11, got ' + api.getValue() + ')');
    (minusEl._clickHandlers.click || []).forEach((fn) => fn());
    (minusEl._clickHandlers.click || []).forEach((fn) => fn());
    t.assert(api.getValue() === 9, 'minus nudges −1 g twice (11 → 9, got ' + api.getValue() + ')');
    // Clamp: nudging below the 0 default min floors at 0.
    for (let i = 0; i < 20; i++) (minusEl._clickHandlers.click || []).forEach((fn) => fn());
    t.assert(api.getValue() === 0, 'minus clamps at min 0 g');
    (plusEl._clickHandlers.click || []).forEach((fn) => fn());
    t.assert(api.getValue() === 1, 'plus from 0 steps to 1 g');

    // Typed readout (user request): typing commits through onChange, and a
    // typed out-of-range number clamps to [min, max] on commit.
    const valEl2 = sb.doc.getElementById('gw2-display-val');
    valEl2.value = '240';
    (valEl2._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === 240, 'typing 240 commits 240 g (got ' + api.getValue() + ')');
    valEl2.value = '7,5';
    (valEl2._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === 7.5, 'a comma decimal is parsed as a point (got ' + api.getValue() + ' g)');
    // A WEIGHT FIELD HOLDS A NUMBER (user request: "don't allow to type non
    // numbers"). Non-numeric keystrokes are stripped AS THEY ARE TYPED, not
    // merely ignored on commit — the field used to show "12k g" while the model
    // held 12, so the readout and the pack disagreed until blur.
    valEl2.value = '12k g';
    (valEl2._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(valEl2.value === '12', 'typed letters and spaces are stripped (got '
      + JSON.stringify(valEl2.value) + ')');
    t.assert(api.getValue() === 12, 'and the model takes the number that is left (got '
      + api.getValue() + ' g)');
    valEl2.value = '1.2.3';
    (valEl2._clickHandlers.input || []);
    (valEl2._clickHandlers.input || []).forEach((fn) => fn());
    // One separator survives ('1.23'), and the readout then states what the
    // MODEL holds — grams round to one decimal, so '1.2'. Two assertions: the
    // write path never sees "1.2.3" as a number, and the field never keeps it.
    t.assert(api.getValue() === 1.2, 'a second decimal separator cannot reach the model (got '
      + api.getValue() + ' g)');
    t.assert(valEl2.value === '1.2', 'and the field shows the parsed value, not the raw text (got '
      + JSON.stringify(valEl2.value) + ')');
    valEl2.value = '-5';
    (valEl2._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(valEl2.value === '5', 'no sign: a weight is not negative (got '
      + JSON.stringify(valEl2.value) + ')');

    valEl2.value = '99999';
    (valEl2._clickHandlers.blur || []).forEach((fn) => fn());
    t.assert(api.getValue() === 10000, 'typed 99999 clamps to the 10000 g max (got ' + api.getValue() + ')');
    t.assert(valEl2.value === '10000', 'blur rewrites the field from the model (got ' + valEl2.value + ')');

    // min/max clamp in GRAMS (a 200 g item must be expressible; a 300 g cap
    // must hold).
    const tiny = w.globalInitTripWeightPicker('gw-min', {}, { initial: 10, unitSystem: 'g', unit: 'g', min: 0, max: 300 });
    tiny.setValue(-5);
    t.assert(tiny.getValue() === 0, 'setValue(-5) clamps to min 0 g');
    tiny.setValue(99999);
    t.assert(tiny.getValue() === 300, 'setValue(99999) clamps to max 300 g');
    tiny.destroy();

    // oz display: API stays grams; hero converts (200 g → 7.05 oz).
    sb.doc._html = w.globalGetTripWeightPickerHtml({ prefix: 'gw3', unitSystem: 'g', unit: 'oz', value: 200, hideFooter: true });
    const apiOZ = w.globalInitTripWeightPicker('gw3', {}, { initial: 200, unitSystem: 'g', unit: 'oz' });
    t.assert(Math.abs(apiOZ.getValue() - 200) < 1, 'oz display keeps the grams API (got ' + apiOZ.getValue() + ')');
    const valEl = sb.doc.getElementById('gw3-display-val');
    t.assert(valEl.value === '7.05', '200 g hero shows 7.05 oz (got ' + valEl.value + ')');
    apiOZ.destroy();

    // Units come from PREFERENCES (no inline toggle — user request): with
    // the storage preference 'oz', the picker resolves 'oz' for display with
    // NO explicit unit; API stays grams.
    sb.sandbox.Storage = { agm: { getWeightUnit: () => 'oz' } };
    sb.doc._html = w.globalGetTripWeightPickerHtml({ prefix: 'gwtp', unitSystem: 'g', value: 200, hideFooter: true });
    const apiPref = w.globalInitTripWeightPicker('gwtp', {}, { initial: 200, unitSystem: 'g' });
    // <1 g tolerance: the display-value model round-trips 200 g → 7.05 oz →
    // 199.9 g (same as the legacy popover's save conversion — not a
    // regression; do not tighten without changing the storage model).
    t.assert(Math.abs(apiPref.getValue() - 200) < 1, 'pref-driven gear init keeps the grams API (got ' + apiPref.getValue() + ')');
    const prefVal = sb.doc.getElementById('gwtp-display-val');
    const prefUnit = sb.doc.getElementById('gwtp-display-unit');
    t.assert(prefUnit.textContent === 'oz', 'pref oz → display unit oz (got ' + prefUnit.textContent + ')');
    t.assert(prefVal.value === '7.05', '200 g hero shows 7.05 oz (got ' + prefVal.value + ')');
    apiPref.destroy();

    // Legacy pref_unit seam WITHOUT Storage.agm (UnitsPanel writes both, but
    // the flat key is the fallback when Storage.agm is absent): gear mode
    // resolves 'oz' from pref_unit alone.
    const sb2 = buildSandbox('');
    vm.runInContext(SRC, sb2.sandbox);
    const w2 = sb2.sandbox.window;
    sb2.sandbox.localStorage = { getItem: (k) => (k === 'pref_unit' ? 'oz' : null) };
    sb2.doc._html = w2.globalGetTripWeightPickerHtml({ prefix: 'gwpf', unitSystem: 'g', value: 200, hideFooter: true });
    const apiPf = w2.globalInitTripWeightPicker('gwpf', {}, { initial: 200, unitSystem: 'g' });
    const pfUnit = sb2.doc.getElementById('gwpf-display-unit');
    t.assert(pfUnit.textContent === 'oz', 'gear mode resolves oz from pref_unit fallback (got ' + pfUnit.textContent + ')');
    t.assert(Math.abs(apiPf.getValue() - 200) < 1, 'pref_unit fallback keeps the grams API');
    apiPf.destroy();
  });

  await tester.group('hideLabel + showTicks: gear fine-tune ruler, no duplicated title', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    // hideLabel: hosts whose chrome already titles the surface (the gear
    // dialog's popover header says "⚖️ Fine-Tune Weight") drop the picker's
    // own label so the text is never duplicated.
    const plain = w.globalGetTripWeightPickerHtml({ prefix: 'hl', unitSystem: 'g', unit: 'g', value: 200, hideFooter: true });
    t.assert(plain.indexOf('class="twt-label"') !== -1, 'default renders the picker label');
    const hidden = w.globalGetTripWeightPickerHtml({ prefix: 'hl2', unitSystem: 'g', unit: 'g', value: 200, hideLabel: true, hideFooter: true });
    t.assert(hidden.indexOf('class="twt-label"') === -1, 'hideLabel omits the picker label');
    t.assert(hidden.indexOf('id="hl2-display-val"') !== -1, 'hideLabel keeps the hero readout');

    // showTicks: 5-tick ruler (endpoint + midpoint labels) + keyboard hint.
    // The user asked for a 0–5 kg range → internal min/max 0–5000 g; the
    // tick labels follow the DISPLAY unit (g here, oz when preferred), so
    // the endpoints read 0 / 2500 g / 5000 g — not kg.
    const ticks = w.globalGetTripWeightPickerHtml({ prefix: 'tk', unitSystem: 'g', unit: 'g', value: 1000, hideFooter: true, min: 0, max: 5000, showTicks: true });
    t.assert((ticks.match(/class="twt-tick"/g) || []).length === 5, 'ruler renders exactly 5 ticks');
    t.assert(ticks.indexOf('id="tk-ticks"') !== -1, 'tick ruler carries the prefixed id');
    t.assert(ticks.indexOf('2500 g') !== -1, 'midpoint label follows min/max (2500 g for 0–5000 g)');
    t.assert(ticks.indexOf('5000 g') !== -1, 'max label follows the capped range (5000 g)');
    t.assert(ticks.indexOf('arrow keys fine-tune') !== -1, 'keyboard hint present (range input handles keys natively)');

    // Endpoint labels derive from the ACTUAL min — a nonzero min renders its
    // own value, never a hardcoded '0'.
    const ticksMin = w.globalGetTripWeightPickerHtml({ prefix: 'tk1', unitSystem: 'kg', value: 10, hideFooter: true, min: 1, max: 40, showTicks: true });
    t.assert(ticksMin.indexOf('1 kg') !== -1 && ticksMin.indexOf('20.5 kg') !== -1 && ticksMin.indexOf('40 kg') !== -1,
      'min/mid/max labels follow a 1–40 kg range');

    // Ticks stay OFF by default (trip pickers keep their compact layout).
    const trip = w.globalGetTripWeightPickerHtml({ prefix: 'tk2', value: 10 });
    t.assert(trip.indexOf('twt-ticks') === -1, 'ticks are opt-in — no ruler in the default trip picker');

    // Midpoint labels follow the display unit (oz) too: 2500 g → 88.2 oz.
    const ticksOz = w.globalGetTripWeightPickerHtml({ prefix: 'tk3', unitSystem: 'g', unit: 'oz', value: 1000, hideFooter: true, min: 0, max: 5000, showTicks: true });
    t.assert(ticksOz.indexOf('88.2 oz') !== -1, 'midpoint label converts to the display unit (2500 g → 88.2 oz)');
    t.assert(ticksOz.indexOf('176.4 oz') !== -1, 'max label converts to the display unit (5000 g → 176.4 oz)');
  });

  await tester.group('unit follows Preferences: trip mode maps oz→lb, legacy pref_unit seam', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;
    // Legacy flat-key seam (UnitsPanel writes both Storage.agm AND pref_unit).
    sb.sandbox.localStorage = { getItem: (k) => (k === 'pref_unit' ? 'oz' : null) };

    const html = w.globalGetTripWeightPickerHtml({ prefix: 'twp', value: 10 });
    t.assert(html.indexOf('twt-unit-toggle') === -1, 'trip mode also has no inline toggle');
    t.assert(html.indexOf('id="twp-display-unit">lb<') !== -1,
      'trip picker resolves lb from an oz preference (got ' + html.match(/twp-display-unit">([^<]+)/) + ')');

    sb.doc._html = html;
    const api = w.globalInitTripWeightPicker('twp', {}, { initial: 10 });
    const valEl = sb.doc.getElementById('twp-display-val');
    t.assert(valEl.value === '22', '10 kg shows 22 lb (got ' + valEl.value + ')');
    t.assert(Math.abs(api.getValue() - 10) < 0.01, 'API stays kg in trip mode (got ' + api.getValue() + ')');
    api.destroy();
  });

  await tester.group("volume mode ('l'): capacity picker — litres, whole-litre steppers, 1–200 L ruler", (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const html = w.globalGetTripWeightPickerHtml({
      prefix: 'cap', unitSystem: 'l', unit: 'L', value: 40,
      min: 1, max: 200, hideLabel: true, hidePresets: true, hideFooter: true, showTicks: true
    });
    t.assert(html.indexOf('id="cap-display-val"') !== -1 && html.indexOf('value="40"') !== -1,
      'the volume readout starts at 40 L');
    t.assert(html.indexOf('id="cap-display-unit">L<') !== -1, 'the display unit is L');
    t.assert(html.indexOf('id="cap-range"') !== -1 && html.indexOf('min="1"') !== -1
      && html.indexOf('max="200"') !== -1, 'the slider spans the 1–200 L range');
    t.assert(html.indexOf('step="1"') !== -1, 'the slider steps one whole litre');
    t.assert(html.indexOf('twt-preset') === -1, 'no trip weight presets are rendered in volume mode');
    t.assert(html.indexOf('1 L') !== -1 && html.indexOf('100.5 L') !== -1 && html.indexOf('200 L') !== -1,
      'the ruler labels min / midpoint / max in litres');
    t.assert(html.indexOf('Capacity in L') !== -1, 'the readout is named for capacity, not pack weight');
    t.assert(html.indexOf('Fine-tune capacity') !== -1 && html.indexOf('Decrease capacity') !== -1,
      'the steppers announce capacity');

    sb.doc._html = html;
    const changes = [];
    const api = w.globalInitTripWeightPicker('cap', { onChange: (l) => changes.push(l) },
      { value: 40, unitSystem: 'l', unit: 'L', min: 1, max: 200 });
    t.assert(api.getValue() === 40, 'init 40 L (got ' + api.getValue() + ')');
    const plusEl = sb.doc.getElementById('cap-step-plus');
    (plusEl._clickHandlers.click || []).forEach((fn) => fn());
    t.assert(api.getValue() === 41, 'plus nudges +1 L (got ' + api.getValue() + ')');
    const valEl = sb.doc.getElementById('cap-display-val');
    valEl.value = '65';
    (valEl._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === 65, 'typing 65 commits 65 L (got ' + api.getValue() + ')');
    t.assert(changes[changes.length - 1] === 65, 'onChange emits litres (got ' + changes[changes.length - 1] + ')');
    valEl.value = '999';
    (valEl._clickHandlers.blur || []).forEach((fn) => fn());
    t.assert(api.getValue() === 200, 'typed 999 clamps to the 200 L max (got ' + api.getValue() + ')');
    api.setValue(0);
    t.assert(api.getValue() === 1, 'setValue(0) clamps to the 1 L min (got ' + api.getValue() + ')');
    api.destroy();
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
