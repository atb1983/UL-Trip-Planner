/**
 * TripDurationPicker.tests.js — canonical trip duration picker.
 * =====================================================================
 * Covers:
 *   1. Pure helpers — preset catalog, compact hours/days summary.
 *   2. getHtml — prefixed ids, 2-col preset grid (icon/label/sub),
 *      slider + readout, HRS/DAYS custom input, Cancel/Confirm footer.
 *   3. init — preset click, slider input, custom input, HRS/DAYS unit
 *      toggle, Cancel → onCancel, Confirm → onConfirm (numeric DAYS),
 *      setValue/getValue day conversion, destroy.
 *
 * Run: node src/components/TripDurationPicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripDurationPicker.mjs'), 'utf8');

// ─── Mock DOM (subset of the TripDesignerView harness) ──────────────────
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
  };
}

function makeMockNodeFromTag(doc, openTag, key) {
  const _attrs = {};
  const attrRe = /([a-z0-9-]+)\s*=\s*["']([^"']*)["']/gi;
  let am;
  while ((am = attrRe.exec(openTag)) !== null) _attrs[am[1].toLowerCase()] = am[2];
  const node = makeMockNode(doc, key);
  node._attrs = _attrs;
  // Mirror real-DOM classList from the parsed class attribute so the
  // component's classList.contains('sunrise')-style lookups work.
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
      // '#prefix-root .tdur-X' style — every element with that class after the
      // root id. Nodes are keyed by match POSITION so repeated same-class
      // elements (6 presets, 2 unit buttons) stay distinct.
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

  await tester.group('TripDurationPicker: source is include-pipeline safe (no imports/exports)', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripDurationPickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripDurationPicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripDurationPicker\s*=/.test(SRC), 'destroy attached to window');
  });

  await tester.group('pure helpers: preset catalog + compact summary', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const chips = w._tripDurationChips();
    t.assert(chips.length === 6, 'mockup preset catalog has 6 entries (got ' + chips.length + ')');
    const labels = chips.map(c => c.label);
    ['1 Hour', '2 Hours', 'Half Day', 'Full Day', 'Weekend', 'Week Long'].forEach((l) => {
      t.assert(labels.indexOf(l) !== -1, 'preset "' + l + '" present');
    });
    const full = chips.filter(c => c.label === 'Full Day')[0];
    t.assert(full.value === 8 && full.unit === 'hour' && full.icon === '🥇' && full.sub === '8 hours',
      'Full Day preset = 8 hours with 🥇 + sub');

    const hrs = w._tripDurationHours;
    t.assert(hrs(0.25) === '6h', '0.25d → "6h"');
    t.assert(hrs(1) === '1d', '1d → "1d"');
    t.assert(hrs(3) === '3d', '3d → "3d"');
    t.assert(hrs(null) === '—', 'null → "—"');
  });

  await tester.group('getHtml: prefixed ids, 2-col preset grid, slider, unit toggle, footer', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const html = w.globalGetTripDurationPickerHtml({ prefix: 'tdur', label: 'Trip Duration', value: 2 });
    t.assert(html.indexOf('id="tdur-root"') !== -1, 'root id prefixed');
    // Count via data-dur= so the .tdur-presets wrapper div is not counted.
    t.assert((html.match(/data-dur="/g) || []).length === 6, '6 preset buttons in the grid');
    t.assert(html.indexOf('class="tdur-ico"') !== -1 && html.indexOf('class="tdur-sub"') !== -1,
      'preset cards carry icon + sub');
    t.assert(html.indexOf('id="tdur-range"') !== -1, 'slider present');
    t.assert(html.indexOf('id="tdur-input"') !== -1, 'custom number input present');
    t.assert(html.indexOf('>HRS<') !== -1 && html.indexOf('>DAYS<') !== -1, 'HRS/DAYS unit toggle present');
    t.assert(html.indexOf('Up to 365 days via custom input') !== -1, '365-day hint present');
    t.assert(html.indexOf('id="tdur-cancel"') !== -1 && html.indexOf('id="tdur-confirm"') !== -1,
      'Cancel/Confirm footer present');
  });

  await tester.group('init: presets, slider, custom input, unit toggle, cancel/confirm, days API', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripDurationPickerHtml({ prefix: 'td', label: 'Trip Duration', value: 2 });
    const changes = [];
    const confirms = [];
    let cancelled = false;
    const api = w.globalInitTripDurationPicker('td', {
      onChange: (days) => changes.push(days),
      onConfirm: (days) => confirms.push(days),
      onCancel: () => { cancelled = true; },
    }, { initial: 2 });

    // (a) Initial 2 days → day unit, value 2.
    t.assert(api.getValue() === 2, 'init 2 days (got ' + api.getValue() + ')');

    // (b) Preset click (Full Day = 8h) → 8/24 = 0.33 days.
    const presets = sb.doc.querySelectorAll('#td-root .tdur-preset');
    const fullDay = presets.filter((n) => n.getAttribute('data-dur') === '8')[0];
    t.assert(!!fullDay, 'Full Day preset node resolvable');
    fullDay._clickHandlers.click[0]({});
    t.assert(Math.abs(api.getValue() - 8 / 24) < 0.01, 'Full Day → 8h ≈ 0.33d (got ' + api.getValue() + ')');
    t.assert(Math.abs(changes[changes.length - 1] - 8 / 24) < 0.01, 'onChange emits 8h as days');

    // (c) Slider input.
    const rangeEl = sb.doc.getElementById('td-range');
    rangeEl.value = '12';
    (rangeEl._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(Math.abs(api.getValue() - 0.5) < 0.001, 'slider 12h → 0.5d (got ' + api.getValue() + ')');

    // (d) Custom input.
    const inputEl = sb.doc.getElementById('td-input');
    inputEl.value = '24';
    (inputEl._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === 1, 'custom input 24h → 1d (got ' + api.getValue() + ')');

    // (e) DAYS unit toggle: 24 → 24 days (24/24=1 → wait, value stays 24 in day unit).
    const unitBtns = sb.doc.querySelectorAll('#td-root .tdur-unit');
    const daysBtn = unitBtns.filter((n) => n.getAttribute('data-unit') === 'day')[0];
    daysBtn._clickHandlers.click[0]({});
    t.assert(api.getValue() === 24, 'DAYS toggle → 24 days (got ' + api.getValue() + ')');
    t.assert(rangeEl.max === '30', 'DAYS unit widens slider max to 30 (got ' + rangeEl.max + ')');

    // (f) Confirm emits days.
    const confirmBtn = sb.doc.getElementById('td-confirm');
    confirmBtn._clickHandlers.click[0]({});
    t.assert(confirms.length === 1 && confirms[0] === 24, 'Confirm emits onConfirm(24 days)');

    // (g) Cancel emits onCancel.
    const cancelBtn = sb.doc.getElementById('td-cancel');
    cancelBtn._clickHandlers.click[0]({});
    t.assert(cancelled, 'Cancel triggers onCancel');

    // (h) setValue converts days → internal unit (0.25 → 6h).
    api.setValue(0.25);
    t.assert(api.getValue() === 0.25, 'setValue(0.25) → 0.25 days (got ' + api.getValue() + ')');
    t.assert(inputEl.value === '6', '0.25d maps to 6 hours in the custom input (got ' + inputEl.value + ')');

    // (i) destroy cleans the instance registry.
    api.destroy();
    t.assert(true, 'destroy runs without throwing');
  });

  return tester.report();
}

runTests().then(ok => { process.exit(ok ? 0 : 1); });
