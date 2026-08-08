/**
 * TripDistancePicker.tests.js — canonical trip distance picker.
 * =====================================================================
 * Covers:
 *   1. Pure helpers — preset catalog, km/mi conversion, formatting.
 *   2. getHtml — prefixed ids, 2-col preset grid (icon/label/sub),
 *      slider, km/mi toggle, Cancel/Confirm footer, hideFooter opt.
 *   3. init — preset click, slider input, cancel/confirm,
 *      setValue/getValue km API, destroy.
 *
 * Run: node src/components/TripDistancePicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripDistancePicker.mjs'), 'utf8');

// ─── Mock DOM (subset of the TripDurationPicker harness) ──────────────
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

  await tester.group('TripDistancePicker: source is include-pipeline safe (no imports/exports)', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripDistancePickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripDistancePicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripDistancePicker\s*=/.test(SRC), 'destroy attached to window');
  });

  await tester.group('pure helpers: preset catalog + km/mi conversion', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const chips = w._tripDistanceChips();
    t.assert(chips.length === 6, 'mockup preset catalog has 6 entries (got ' + chips.length + ')');
    const labels = chips.map(c => c.label);
    ['5 km', '10 km', 'Half Marathon', 'Marathon', '50 km', '100 km'].forEach((l) => {
      t.assert(labels.indexOf(l) !== -1, 'preset "' + l + '" present');
    });
    const marathon = chips.filter(c => c.label === 'Marathon')[0];
    t.assert(marathon.km === 42 && marathon.icon === '🏅' && marathon.subMi === '26.2 mi',
      'Marathon preset = 42 km with 🏅 + 26.2 mi sub');

    // Activity-aware catalogs (TODO item 5): run → running distances,
    // cycle → riding distances, everything else keeps the general set.
    const runChips = w._tripDistanceChips('run');
    const runLabels = runChips.map(c => c.label);
    t.assert(runChips.length === 4, 'run catalog has 4 entries (got ' + runChips.length + ')');
    ['5 km', '10 km', 'Half Marathon', 'Marathon'].forEach((l) => {
      t.assert(runLabels.indexOf(l) !== -1, 'run preset "' + l + '" present');
    });
    t.assert(runLabels.indexOf('50 km') === -1, 'run catalog drops the 50 km ultra preset');
    const runSub = runChips.filter(c => c.label === '5 km')[0].subKm;
    t.assert(runSub === '5k run', 'run 5 km sub reads "5k run" (got: ' + runSub + ')');

    const cycleChips = w._tripDistanceChips('cycle');
    const cycleLabels = cycleChips.map(c => c.label);
    t.assert(cycleChips.length === 4, 'cycle catalog has 4 entries (got ' + cycleChips.length + ')');
    ['10 km', '25 km', '50 km', '100 km'].forEach((l) => {
      t.assert(cycleLabels.indexOf(l) !== -1, 'cycle preset "' + l + '" present');
    });
    t.assert(cycleLabels.indexOf('Half Marathon') === -1,
      'cycle catalog never says Half Marathon (activity-relevant chips)');

    // Unknown/custom activities fall back to the general catalog.
    t.assert(w._tripDistanceChips('hike').length === 6, 'hike falls back to the general 6-chip catalog');
    t.assert(w._tripDistanceChips('custom').length === 6, 'custom falls back to the general 6-chip catalog');
    t.assert(w._tripDistanceChips('nonsense').length === 6, 'unknown activity falls back to the general catalog');

    const conv = w._tripDistanceConvert;
    t.assert(Math.abs(conv(10, 'km', 'mi') - 6.2) < 0.1, '10 km ≈ 6.2 mi (got ' + conv(10, 'km', 'mi') + ')');
    t.assert(Math.abs(conv(6.2, 'mi', 'km') - 10) < 0.1, '6.2 mi ≈ 10 km');
    t.assert(conv(42, 'km', 'km') === 42, 'same-unit no-op');
    t.assert(conv('nope', 'km', 'mi') === 0, 'NaN input → 0');

    const fmt = w._tripDistanceFormat;
    t.assert(fmt(12, 'km') === '12 km', '12 km formats as "12 km"');
    t.assert(fmt(12, 'mi') === '7.5 mi', '12 km → "7.5 mi"');
  });

  await tester.group('getHtml: prefixed ids, preset grid, slider, footer (no unit toggle)', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const html = w.globalGetTripDistancePickerHtml({ prefix: 'tdist', label: 'Trip Distance', value: 10 });
    t.assert(html.indexOf('id="tdist-root"') !== -1, 'root id prefixed');
    t.assert((html.match(/data-dist="/g) || []).length === 6, '6 preset buttons in the grid');
    t.assert(html.indexOf('class="tdist-ico"') !== -1 && html.indexOf('class="tdist-sub"') !== -1,
      'preset cards carry icon + sub');
    t.assert(html.indexOf('id="tdist-range"') !== -1, 'slider present');
    t.assert(html.indexOf('tdist-unit-toggle') === -1 && html.indexOf('>mi<') === -1,
      'km/mi unit toggle removed from the markup');
    t.assert(html.indexOf('id="tdist-cancel"') !== -1 && html.indexOf('id="tdist-confirm"') !== -1,
      'Cancel/Confirm footer present');

    const inline = w.globalGetTripDistancePickerHtml({ prefix: 'tdist', value: 10, hideFooter: true });
    t.assert(inline.indexOf('tdist-footer') === -1, 'hideFooter omits the footer');
  });

  await tester.group('init: presets, slider, cancel/confirm, km API', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripDistancePickerHtml({ prefix: 'td', label: 'Trip Distance', value: 10 });
    const changes = [];
    const confirms = [];
    let cancelled = false;
    const api = w.globalInitTripDistancePicker('td', {
      onChange: (km) => changes.push(km),
      onConfirm: (km) => confirms.push(km),
      onCancel: () => { cancelled = true; },
    }, { initial: 10 });

    // (a) Initial 10 km.
    t.assert(api.getValue() === 10, 'init 10 km (got ' + api.getValue() + ')');

    // (b) Preset click (Marathon = 42 km).
    const presets = sb.doc.querySelectorAll('#td-root .tdist-preset');
    const marathon = presets.filter((n) => n.getAttribute('data-dist') === '42')[0];
    t.assert(!!marathon, 'Marathon preset node resolvable');
    marathon._clickHandlers.click[0]({});
    t.assert(api.getValue() === 42, 'Marathon → 42 km (got ' + api.getValue() + ')');
    t.assert(changes[changes.length - 1] === 42, 'onChange emits 42 km');

    // (c) Slider input.
    const rangeEl = sb.doc.getElementById('td-range');
    rangeEl.value = '21';
    (rangeEl._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === 21, 'slider 21 → 21 km (got ' + api.getValue() + ')');

    // (d) The display stays km (the km/mi unit toggle was removed per user
    //     request) — the readout + API both stay in km.
    const valEl = sb.doc.getElementById('td-display-val');
    t.assert(valEl.textContent === '21', 'display shows 21 km (got ' + valEl.textContent + ')');
    t.assert(sb.doc.querySelectorAll('#td-root .tdist-unit').length === 1,
      'unit toggle removed (only the display-unit span remains)');

    // (e) Confirm emits km (21).
    const confirmBtn = sb.doc.getElementById('td-confirm');
    confirmBtn._clickHandlers.click[0]({});
    t.assert(confirms.length === 1 && confirms[0] === 21,
      'Confirm emits onConfirm(21 km) (got ' + confirms[0] + ')');

    // (f) Cancel emits onCancel.
    const cancelBtn = sb.doc.getElementById('td-cancel');
    cancelBtn._clickHandlers.click[0]({});
    t.assert(cancelled, 'Cancel triggers onCancel');

    // (g) setValue clamps to the min (default 1).
    api.setValue(0);
    t.assert(api.getValue() === 1, 'setValue(0) clamps to min 1 km (got ' + api.getValue() + ')');

    // (h) min opt (0) — used by the designer Details host.
    const sb2 = buildSandbox(w.globalGetTripDistancePickerHtml({ prefix: 'tdz', value: 0, min: 0, hideFooter: true }));
    vm.runInContext(SRC, sb2.sandbox);
    const api2 = sb2.sandbox.window.globalInitTripDistancePicker('tdz', {}, { initial: 0, min: 0, hideFooter: true });
    t.assert(api2.getValue() === 0, 'min:0 allows 0 km (unset state)');

    // (i) destroy cleans the instance registry.
    api.destroy();
    t.assert(true, 'destroy runs without throwing');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
