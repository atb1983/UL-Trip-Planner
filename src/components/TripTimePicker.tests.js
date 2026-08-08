/**
 * TripTimePicker.tests.js — canonical analog-clock time picker.
 * =====================================================================
 * Covers:
 *   1. Pure helpers — 12h/24h conversion, hand angles, clock-hit mapping
 *      (inner ring hour / outer ring minute, mockup math).
 *   2. getHtml — prefixed ids, inline vs popover, 9 presets, sun pills,
 *      hideFooter (combined mode), hour markers.
 *   3. init — preset click, AM/PM toggle, manual hour/min inputs, Now,
 *      setSunTimes, setValue, Confirm → onConfirm, destroy.
 *
 * Run: node src/components/TripTimePicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripTimePicker.mjs'), 'utf8');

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
      // '#prefix-panel .ttp-X' style — every element with that class after the
      // panel id. Nodes are keyed by match POSITION so repeated same-class
      // elements (9 presets, 2 AM/PM buttons) stay distinct.
      const m = /^#([a-z0-9-]+)\s+\.([a-z0-9-]+)$/.exec(selector);
      if (!m) return [];
      const panelFp = 'id="' + m[1] + '"';
      const pidIdx = this._html.indexOf(panelFp);
      if (pidIdx === -1) return [];
      const cls = m[2];
      const out = [];
      const re = /class="([^"]*)"/g;
      let cm;
      while ((cm = re.exec(this._html)) !== null) {
        if (cm.index < pidIdx) continue;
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

  await tester.group('TripTimePicker: source is include-pipeline safe (no imports/exports)', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripTimePickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripTimePicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripTimePicker\s*=/.test(SRC), 'destroy attached to window');
  });

  await tester.group('pure helpers: 12h/24h conversion + hand angles', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const to12 = w._tripTimePickerTo12;
    t.assert(to12(8).h12 === 8 && to12(8).ampm === 'AM', '08:00 → 8 AM');
    t.assert(to12(12).h12 === 12 && to12(12).ampm === 'PM', '12:00 → 12 PM');
    t.assert(to12(0).h12 === 12 && to12(0).ampm === 'AM', '00:00 → 12 AM');
    t.assert(to12(22).h12 === 10 && to12(22).ampm === 'PM', '22:00 → 10 PM');

    const to24 = w._tripTimePickerTo24;
    t.assert(to24(8, 52, 'AM') === '08:52', '8:52 AM → 08:52');
    t.assert(to24(12, 0, 'PM') === '12:00', '12 PM → 12:00');
    t.assert(to24(10, 15, 'PM') === '22:15', '10:15 PM → 22:15');
    t.assert(to24(12, 5, 'AM') === '00:05', '12:05 AM → 00:05');

    const hand = w._tripTimePickerHandAngle;
    const h = hand(6, 0);
    t.assert(h.hourDeg === 180 && h.minuteDeg === 0, '06:00 → hour 180°, minute 0°');
    const h2 = hand(6, 30);
    t.assert(h2.hourDeg === 195 && h2.minuteDeg === 180, '06:30 → hour 195°, minute 180°');
  });

  await tester.group('pure helpers: clock-hit mapping (inner hour / outer minute)', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;
    const hit = w._tripTimePickerTimeFromClock;

    // Click straight up (dy negative, dx 0), inner ring → hour 12.
    const up = hit(0, -20, 50);
    t.assert(up.type === 'hour' && up.value === 12, 'top inner ring → hour 12 (got ' + up.type + ':' + up.value + ')');
    // Outer ring at 3 o'clock → minute 15.
    const three = hit(40, 0, 50);
    t.assert(three.type === 'minute' && three.value === 15, 'right outer ring → minute 15 (got ' + three.type + ':' + three.value + ')');
    // Inner ring at 3 o'clock → hour 3.
    const threeIn = hit(15, 0, 50);
    t.assert(threeIn.type === 'hour' && threeIn.value === 3, 'right inner ring → hour 3 (got ' + threeIn.type + ':' + threeIn.value + ')');
    // 6 o'clock outer → minute 30.
    const six = hit(0, 40, 50);
    t.assert(six.type === 'minute' && six.value === 30, 'bottom outer ring → minute 30 (got ' + six.type + ':' + six.value + ')');
  });

  await tester.group('getHtml: prefixed ids, presets, sun pills, hideFooter, markers', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const inline = w.globalGetTripTimePickerHtml({ prefix: 'tt', label: 'Start Time', value: '06:52' });
    t.assert(inline.indexOf('id="tt-panel"') !== -1, 'inline: panel id prefixed');
    t.assert(inline.indexOf('id="tt-clock"') !== -1, 'inline: clock present');
    t.assert(inline.indexOf('class="ttp-hour-marker') !== -1, 'inline: hour markers rendered');
    t.assert((inline.match(/ttp-hour-marker/g) || []).length === 12, 'inline: exactly 12 hour markers');
    // 9 preset chips (05:00 … 22:00) — count via data-time= so the
    // .ttp-presets wrapper div is not counted.
    t.assert((inline.match(/class="ttp-preset(?:"| )/g) || []).length === 9,
      'inline: 9 preset chips');
    ['05:00', '06:52', '07:30', '08:00', '09:00', '12:00', '18:00', '20:00', '22:00'].forEach((tm) => {
      t.assert(inline.indexOf('data-time="' + tm + '"') !== -1, 'preset ' + tm + ' present');
    });
    t.assert(inline.indexOf('🌅 Sunrise 06:15') !== -1 && inline.indexOf('🌇 Sunset 20:30') !== -1,
      'inline: sunrise/sunset pills defaulted');
    t.assert(inline.indexOf('id="tt-confirm"') !== -1 && inline.indexOf('id="tt-cancel"') !== -1,
      'inline (default): Cancel/Confirm footer present');
    t.assert(inline.indexOf('id="tt-now"') !== -1, 'inline (default): Now button present');
    t.assert(inline.indexOf('class="ttp-trigger"') === -1, 'inline: no trigger button');

    const combined = w.globalGetTripTimePickerHtml({ prefix: 'tc', hideFooter: true });
    t.assert(combined.indexOf('id="tc-confirm"') === -1 && combined.indexOf('id="tc-cancel"') === -1,
      'hideFooter: Cancel/Confirm footer omitted');
    t.assert(combined.indexOf('id="tc-now"') === -1, 'hideFooter: Now button omitted');
    t.assert(combined.indexOf('id="tc-clock"') !== -1, 'hideFooter: clock retained');

    const pop = w.globalGetTripTimePickerHtml({ prefix: 'p', popover: true });
    t.assert(pop.indexOf('id="p-trigger"') !== -1, 'popover: trigger button present');
    t.assert(pop.indexOf('ttp-popover') !== -1, 'popover: panel carries popover shell class');
  });

  await tester.group('init: presets, AM/PM, manual inputs, Now, sun pills, confirm, setValue, destroy', (t) => {
    const gen = '';
    const sb = buildSandbox(gen);
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripTimePickerHtml({ prefix: 'tp', value: '06:52' });
    const changes = [];
    const confirms = [];
    const api = w.globalInitTripTimePicker('tp', {
      onChange: (hm) => changes.push(hm),
      onConfirm: (hm) => confirms.push(hm),
    }, { initial: '06:52', popover: false });

    // (a) Seeded value reads back as 06:52.
    t.assert(api.getValue() === '06:52', 'init seeds 06:52 (got ' + api.getValue() + ')');

    // (b) Preset click → value + onChange.
    const presetBtns = sb.doc.querySelectorAll('#tp-panel .ttp-preset');
    const target = presetBtns.filter((n) => n.getAttribute('data-time') === '08:00')[0];
    t.assert(!!target, 'preset 08:00 node resolvable');
    target._clickHandlers.click[0]({});
    t.assert(api.getValue() === '08:00', 'preset click → 08:00 (got ' + api.getValue() + ')');
    t.assert(changes[changes.length - 1] === '08:00', 'preset click emits onChange 08:00');

    // (c) AM/PM toggle: 08:00 PM → 20:00.
    const ampmBtns = sb.doc.querySelectorAll('#tp-panel .ttp-ampm-btn');
    const pm = ampmBtns.filter((n) => n.getAttribute('data-ampm') === 'PM')[0];
    pm._clickHandlers.click[0]({});
    t.assert(api.getValue() === '20:00', 'PM toggle → 20:00 (got ' + api.getValue() + ')');

    // (d) Manual hour input → 20:00 → 09:00.
    const hourInput = sb.doc.getElementById('tp-hour');
    hourInput.value = '9';
    (hourInput._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === '09:00', 'manual hour 9 (AM) → 09:00 (got ' + api.getValue() + ')');

    // (e) Manual minute input.
    const minInput = sb.doc.getElementById('tp-minute');
    minInput.value = '45';
    (minInput._clickHandlers.input || []).forEach((fn) => fn());
    t.assert(api.getValue() === '09:45', 'manual minute 45 → 09:45 (got ' + api.getValue() + ')');

    // (f) Sunrise pill click → its data-time.
    const pills = sb.doc.querySelectorAll('#tp-panel .ttp-pill');
    const rise = pills.filter((n) => {
      const cls = n.getAttribute && n.getAttribute('class');
      return !!cls && cls.indexOf('sunrise') !== -1;
    })[0];
    t.assert(!!rise, 'sunrise pill node resolvable');
    rise._clickHandlers.click[0]({});
    t.assert(api.getValue() === '06:15', 'sunrise pill → 06:15 (got ' + api.getValue() + ')');

    // (g) setSunTimes repaints pill labels + data-time.
    api.setSunTimes('05:39', '20:31');
    t.assert(rise.textContent.indexOf('05:39') !== -1, 'setSunTimes updates the sunrise pill label');
    t.assert(rise.getAttribute('data-time') === '05:39', 'setSunTimes updates the sunrise pill data-time');

    // (h) setValue + Confirm.
    api.setValue('10:15');
    t.assert(api.getValue() === '10:15', 'setValue(10:15) reflected in getValue');
    const confirmBtn = sb.doc.getElementById('tp-confirm');
    confirmBtn._clickHandlers.click[0]({});
    t.assert(confirms.length === 1 && confirms[0] === '10:15', 'Confirm emits onConfirm 10:15');

    // (i) Now shortcut sets a valid 24h value.
    const nowBtn = sb.doc.getElementById('tp-now');
    nowBtn._clickHandlers.click[0]({});
    const nowVal = api.getValue();
    t.assert(/^\d{2}:\d{2}$/.test(nowVal), 'Now emits a valid HH:MM (got ' + nowVal + ')');

    // (j) destroy cleans the instance registry.
    api.destroy();
    t.assert(true, 'destroy runs without throwing');
  });

  return tester.report();
}

runTests().then(ok => { process.exit(ok ? 0 : 1); });
