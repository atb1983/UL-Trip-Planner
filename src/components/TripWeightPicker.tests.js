/**
 * TripWeightPicker.tests.js — canonical trip pack weight picker.
 * =====================================================================
 * Covers:
 *   1. Pure helpers — preset catalog, kg/lb conversion, formatting.
 *   2. getHtml — prefixed ids, 2-col preset grid (icon/label/sub),
 *      slider, kg/lb toggle, Cancel/Confirm footer.
 *   3. init — preset click, slider input, unit toggle, cancel/confirm,
 *      setValue/getValue kg API, destroy.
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

  await tester.group('getHtml: prefixed ids, preset grid, slider, unit toggle, footer', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const html = w.globalGetTripWeightPickerHtml({ prefix: 'twt', label: 'Pack Weight', value: 10 });
    t.assert(html.indexOf('id="twt-root"') !== -1, 'root id prefixed');
    t.assert((html.match(/data-weight="/g) || []).length === 6, '6 preset buttons in the grid');
    t.assert(html.indexOf('class="twt-ico"') !== -1 && html.indexOf('class="twt-sub"') !== -1,
      'preset cards carry icon + sub');
    t.assert(html.indexOf('id="twt-range"') !== -1, 'slider present');
    t.assert(html.indexOf('>kg<') !== -1 && html.indexOf('>lb<') !== -1, 'kg/lb unit toggle present');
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

    // (d) lb toggle: 12 kg → 26.5 lb displayed; API stays kg.
    const unitBtns = sb.doc.querySelectorAll('#tw-root .twt-unit');
    const lbBtn = unitBtns.filter((n) => n.getAttribute('data-unit') === 'lb')[0];
    lbBtn._clickHandlers.click[0]({});
    t.assert(Math.abs(api.getValue() - 12) < 0.01, 'unit toggle keeps kg API (got ' + api.getValue() + ')');
    const valEl = sb.doc.getElementById('tw-display-val');
    t.assert(valEl.textContent === '26.5', 'lb display shows 26.5 lb (got ' + valEl.textContent + ')');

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

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
