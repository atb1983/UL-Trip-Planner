/**
 * TripCombinedPicker.tests.js — canonical combined date + time picker.
 * =====================================================================
 * The component COMPOSES TripDatePicker + TripTimePicker: it renders two
 * hosts + a shared Cancel/✓ Apply footer, mounts the sub-pickers with
 * sub-prefixes (hideConfirm / hideFooter), and combines their values.
 * These tests stub the two sub-picker globals so the composition logic
 * (host markup, sub-prefix mounting, footer wiring, ISO combine, value
 * delegation, destroy) is tested without their full DOM.
 *
 * Run: node src/components/TripCombinedPicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripCombinedPicker.mjs'), 'utf8');

// ─── Mock DOM (hosts + footer; sub-picker html is stubbed) ────────────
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

function buildSandbox(html, stubs) {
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
    querySelectorAll() { return []; },
    querySelector() { return null; },
  };
  const windowObj = { document: doc, ...(stubs || {}) };
  const sb = { console, setTimeout, clearTimeout, Date, document: doc, window: windowObj };
  vm.createContext(sb);
  return { sandbox: sb, doc };
}

/** Build sub-picker stubs that record mount calls + return controllable apis. */
function makeSubPickerStubs() {
  const mounts = { date: [], time: [] };
  const apis = {};
  const stubs = {
    globalGetTripDatePickerHtml(opts) {
      mounts.date.push({ type: 'getHtml', opts });
      return '<div id="' + opts.prefix + '-panel">STUB DATE</div>';
    },
    globalInitTripDatePicker(prefix, cbs, opts) {
      mounts.date.push({ type: 'init', prefix, cbs, opts });
      const api = {
        _value: (opts.initial || '').split('T')[0] || '',
        getValue() { return api._value; },
        setValue(v) { api._value = String(v); },
        setSunTimes() {}, destroy() {},
      };
      apis[prefix] = api;
      return api;
    },
    globalDestroyTripDatePicker(prefix) { mounts.date.push({ type: 'destroy', prefix }); },
    globalGetTripTimePickerHtml(opts) {
      mounts.time.push({ type: 'getHtml', opts });
      return '<div id="' + opts.prefix + '-panel">STUB TIME</div>';
    },
    globalInitTripTimePicker(prefix, cbs, opts) {
      mounts.time.push({ type: 'init', prefix, cbs, opts });
      const api = {
        _value: (opts.initial || '08:00').substring(0, 5),
        getValue() { return api._value; },
        setValue(v) { api._value = String(v).substring(0, 5); },
        setSunTimes() {}, destroy() {},
      };
      apis[prefix] = api;
      return api;
    },
    globalDestroyTripTimePicker(prefix) { mounts.time.push({ type: 'destroy', prefix }); },
  };
  return { stubs, mounts, apis };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripCombinedPicker: source is include-pipeline safe (no imports/exports)', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripCombinedPickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripCombinedPicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripCombinedPicker\s*=/.test(SRC), 'destroy attached to window');
    t.assert(/globalInitTripDatePicker/.test(SRC) && /globalInitTripTimePicker/.test(SRC),
      'composes the canonical sub-pickers');
  });

  await tester.group('getHtml: host wrapper with date/time hosts + shared footer', (t) => {
    const { stubs } = makeSubPickerStubs();
    const sb = buildSandbox('', stubs);
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const html = w.globalGetTripCombinedPickerHtml({ prefix: 'tdc', label: 'Start' });
    t.assert(html.indexOf('id="tdc-root"') !== -1, 'root id prefixed');
    t.assert(html.indexOf('id="tdc-date-host"') !== -1 && html.indexOf('id="tdc-time-host"') !== -1,
      'date + time hosts present');
    t.assert(html.indexOf('id="tdc-cancel"') !== -1 && html.indexOf('id="tdc-confirm"') !== -1,
      'shared Cancel/✓ Apply footer present');
    t.assert(html.indexOf('class="tdc-hosts"') !== -1, 'hosts row present');
  });

  await tester.group('init: mounts sub-pickers with sub-prefixes, wires footer, combines ISO', (t) => {
    const { stubs, mounts, apis } = makeSubPickerStubs();
    const sb = buildSandbox('', stubs);
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripCombinedPickerHtml({ prefix: 'tdc', label: 'Start' });
    const changes = [];
    const confirms = [];
    let cancelled = false;
    const api = w.globalInitTripCombinedPicker('tdc', {
      onChange: (iso) => changes.push(iso),
      onConfirm: (iso) => confirms.push(iso),
      onCancel: () => { cancelled = true; },
    }, { value: '2026-08-20T09:30', sunTimes: { sunrise: '06:15', sunset: '20:30' } });

    // (a) Sub-pickers mounted with sub-prefixes + combined-mode opts.
    const dateInits = mounts.date.filter(m => m.type === 'init');
    const timeInits = mounts.time.filter(m => m.type === 'init');
    t.assert(dateInits.length === 1 && dateInits[0].prefix === 'tdc-date',
      'date picker inited with sub-prefix tdc-date');
    t.assert(dateInits[0].opts.hideConfirm === true, 'date picker hides its own confirm (shared footer)');
    t.assert(timeInits.length === 1 && timeInits[0].prefix === 'tdc-time',
      'time picker inited with sub-prefix tdc-time');
    t.assert(timeInits[0].opts.hideFooter === true, 'time picker hides its footer (shared footer)');

    // (b) Seeded value flows into both sub-pickers.
    t.assert(apis['tdc-date']._value === '2026-08-20', 'date seeded 2026-08-20');
    t.assert(apis['tdc-time']._value === '09:30', 'time seeded 09:30');

    // (c) getValue combines date + time.
    t.assert(api.getValue() === '2026-08-20T09:30', 'getValue → combined ISO (got ' + api.getValue() + ')');

    // (d) Sub-value changes reflect through getValue.
    apis['tdc-date']._value = '2026-09-01';
    apis['tdc-time']._value = '07:45';
    t.assert(api.getValue() === '2026-09-01T07:45', 'getValue follows sub-picker changes');

    // (e) setValue delegates to both sub-pickers.
    api.setValue('2026-12-25T08:00');
    t.assert(apis['tdc-date']._value === '2026-12-25', 'setValue → date sub-picker');
    t.assert(apis['tdc-time']._value === '08:00', 'setValue → time sub-picker');

    // (f) Confirm emits combined ISO (no date → onError guard).
    const confirmBtn = sb.doc.getElementById('tdc-confirm');
    confirmBtn._clickHandlers.click[0]({});
    t.assert(confirms.length === 1 && confirms[0] === '2026-12-25T08:00',
      '✓ Apply emits combined ISO (got ' + confirms[0] + ')');

    // (g) Cancel emits onCancel.
    const cancelBtn = sb.doc.getElementById('tdc-cancel');
    cancelBtn._clickHandlers.click[0]({});
    t.assert(cancelled, 'Cancel triggers onCancel');

    // (h) destroy tears down both sub-pickers.
    api.destroy();
    t.assert(mounts.date.some(m => m.type === 'destroy' && m.prefix === 'tdc-date'),
      'date sub-picker destroyed');
    t.assert(mounts.time.some(m => m.type === 'destroy' && m.prefix === 'tdc-time'),
      'time sub-picker destroyed');
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
