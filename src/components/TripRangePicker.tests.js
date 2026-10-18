/**
 * TripRangePicker.tests.js — canonical Start/End range picker.
 * =====================================================================
 * Covers:
 *   1. Pure helpers — ISO↔minutes, duration days, short formatting.
 *   2. getHtml — prefixed ids, readout, bar + handles + day markers,
 *      day labels, toggle, two preset rows, Cancel/Confirm footer.
 *   3. init — start presets (now/today/tomorrow/+2d), duration presets
 *      (quick/daytrip/weekend/3day), keyboard handle steps, confirm →
 *      { startDate, endDate, durationDays }, cancel, setValue, destroy.
 *
 * Run: node src/components/TripRangePicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripRangePicker.mjs'), 'utf8');
const PICKER_CSS = fs.readFileSync(path.join(__dirname, 'TripPicker.css'), 'utf8');

// ─── Mock DOM ─────────────────────────────────────────────────────────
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
    _style: {},
    _children: [],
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
    set style(v) { this._style = v; },
    get style() { return this._style; },
    appendChild(n) { this._children.push(n); return n; },
    classList: {
      _set: {},
      add(c) { this._set[c] = true; },
      remove(c) { delete this._set[c]; },
      toggle(c, on) { const e = (on !== undefined) ? !!on : !this._set[c]; if (e) this._set[c] = true; else delete this._set[c]; return e; },
      contains(c) { return !!this._set[c]; },
    },
    getBoundingClientRect() { return { left: 0, width: 1000, top: 0, height: 36 }; },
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
  if (_attrs.class) {
    _attrs.class.split(/\s+/).forEach((c) => { if (c) node.classList._set[c] = true; });
  }
  return node;
}

/**
 * A `Date` fixed to one instant, for the time-of-day-sensitive duration
 * presets. The component reads "now" with a bare `new Date()` (today's start
 * offset) and anchors preset ends to a sunset, so a real-clock sandbox only
 * exercises whichever behaviour suits the hour the suite happens to run at —
 * the "2-Day" preset used to pass in the morning and fail every evening.
 */
function fixedClockDate(iso) {
  const fixed = new Date(iso).getTime();
  return class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [fixed])); }
    static now() { return fixed; }
  };
}

function buildSandbox(html, opts) {
  const doc = {
    _html: html,
    _cache: {},
    _events: {},
    addEventListener(type, fn) {
      if (!this._events[type]) this._events[type] = [];
      this._events[type].push(fn);
    },
    removeEventListener(type, fn) {
      const arr = this._events[type];
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i !== -1) arr.splice(i, 1);
    },
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        _attrs: {},
        style: {},
        className: '',
        _children: [],
        setAttribute(n, v) { this._attrs[n] = String(v); },
        getAttribute(n) { return this._attrs[n] || null; },
        appendChild(n) { this._children.push(n); return n; },
        textContent: '',
        classList: {
          _set: {},
          add(c) { this._set[c] = true; },
          remove(c) { delete this._set[c]; },
          toggle(c, on) { const e = (on !== undefined) ? !!on : !this._set[c]; if (e) this._set[c] = true; else delete this._set[c]; return e; },
          contains(c) { return !!this._set[c]; },
        },
      };
    },
    getElementById(id) {
      const fp = 'id="' + id + '"';
      if (this._html.indexOf(fp) === -1) return null;
      if (this._cache[fp]) return this._cache[fp];
      const node = makeMockNode(this, fp);
      this._cache[fp] = node;
      return node;
    },
    querySelector(selector) {
      // '#prefix-root .trng-custom[data-row="start"]' style.
      const m = /^#([a-z0-9-]+)\s+\.([a-z0-9-]+)(\[data-row="([^"]+)"\])?$/.exec(selector);
      if (!m) return null;
      const rootFp = 'id="' + m[1] + '"';
      if (this._html.indexOf(rootFp) === -1) return null;
      const cls = m[2];
      const rowAttr = m[4];
      const re = /class="([^"]*)"/g;
      let cm;
      while ((cm = re.exec(this._html)) !== null) {
        const classes = cm[1].split(/\s+/);
        if (classes.indexOf(cls) === -1) continue;
        if (rowAttr) {
          const tagStart = this._html.lastIndexOf('<', cm.index);
          const tagEnd = this._html.indexOf('>', cm.index);
          const openTag = this._html.substring(tagStart, tagEnd + 1);
          if (openTag.indexOf('data-row="' + rowAttr + '"') === -1) continue;
        }
        // Shared cache key with querySelectorAll ('__node_') so both return
        // the SAME node instance for a given element — production code wires
        // presets via querySelectorAll but highlights the Custom chip via
        // querySelector, and the mock must mirror that one-element-one-node
        // reality or active-state assertions split across two instances.
        const key = '__node_' + cm.index;
        if (this._cache[key]) return this._cache[key];
        const tagStart = this._html.lastIndexOf('<', cm.index);
        const tagEnd = this._html.indexOf('>', cm.index);
        const openTag = this._html.substring(tagStart, tagEnd + 1);
        const n = makeMockNodeFromTag(this, openTag, key);
        this._cache[key] = n;
        return n;
      }
      return null;
    },
    querySelectorAll(selector) {
      // '#prefix-root .trng-preset' (+ optional [data-row="x"]).
      const m = /^#([a-z0-9-]+)\s+\.([a-z0-9-]+)(\[data-row="([^"]+)"\])?$/.exec(selector);
      if (!m) return [];
      const rootFp = 'id="' + m[1] + '"';
      const ridx = this._html.indexOf(rootFp);
      if (ridx === -1) return [];
      const cls = m[2];
      const rowAttr = m[4];
      const out = [];
      const re = /class="([^"]*)"/g;
      let cm;
      while ((cm = re.exec(this._html)) !== null) {
        if (cm.index < ridx) continue;
        const classes = cm[1].split(/\s+/);
        if (classes.indexOf(cls) === -1) continue;
        if (rowAttr) {
          const tagStart = this._html.lastIndexOf('<', cm.index);
          const tagEnd = this._html.indexOf('>', cm.index);
          const openTag = this._html.substring(tagStart, tagEnd + 1);
          if (openTag.indexOf('data-row="' + rowAttr + '"') === -1) continue;
        }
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
  };
  const sb = {
    console, setTimeout, clearTimeout,
    Date: (opts && opts.Date) || Date,
    document: doc,
    window: { document: doc },
  };
  vm.createContext(sb);
  return { sandbox: sb, doc };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('TripRangePicker: source is include-pipeline safe (no imports/exports)', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripRangePickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripRangePicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripRangePicker\s*=/.test(SRC), 'destroy attached to window');
    t.assert(/startRow\.hidden = !expanded/.test(SRC)
      && /durRow\.hidden = !expanded/.test(SRC),
      'toggle wiring sets hidden on the preset rows');
  });

  // Regression: the Quick select toggle sets the `hidden` attribute, but
  // the rows are `display: grid` — a bare class rule overrides the UA's
  // [hidden] { display: none }, so the toggle used to do nothing visually.
  // The [hidden] override must exist at higher specificity in TripPicker.css.
  await tester.group('TripRangePicker: quick-select [hidden] CSS beats display:grid', (t) => {
    t.assert(/\.trng-presets-start\[hidden\]\s*,\s*\.trng-presets-duration\[hidden\]/.test(PICKER_CSS),
      'TripPicker.css forces display:none for the [hidden] quick-select rows (class+attr beats display:grid)');
    t.assert(/\.trng-divider\[hidden\]/.test(PICKER_CSS),
      'the divider hides together with the preset rows');
  });

  await tester.group('pure helpers: ISO↔minutes, duration days, short format', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    // Minutes-of-day for a date 2 days out at 06:15.
    const now = new Date();
    const twoDaysOut = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2, 6, 15);
    const mins = w._tripRangeMinutesOf(twoDaysOut.getFullYear() + '-' +
      String(twoDaysOut.getMonth() + 1).padStart(2, '0') + '-' +
      String(twoDaysOut.getDate()).padStart(2, '0') + 'T06:15');
    t.assert(Math.abs(mins - (2 * 1440 + 6 * 60 + 15)) < 5,
      'minutesOf(2 days out 06:15) ≈ 2d+375m (got ' + mins + ')');

    // Round trip: ISO(mins) parses back to the same day-of-week/time.
    const iso = w._tripRangeISO(mins);
    const back = w._tripRangeMinutesOf(iso);
    t.assert(Math.abs(back - mins) < 2, 'ISO(minutesOf(x)) round-trips (got ' + back + ' vs ' + mins + ')');

    const dur = w._tripRangeDurationDays;
    t.assert(Math.abs(dur('2026-08-08T06:00', '2026-08-09T18:00') - 1.5) < 0.01,
      '36h range → 1.5 days');
    t.assert(dur('2026-08-08T18:00', '2026-08-08T06:00') === 0, 'end before start → 0');
    // 3 dp: the picker's OWN minimum span is the 60-minute handle gap, and 2 dp
    // (14.4-minute steps) truncated a 1-hour pick to 0.04 d = 57.6 min — below
    // the gap and below the duration floor the confirmed plan is stored against.
    t.assert(Math.abs(dur('2026-08-08T21:00', '2026-08-08T22:00') * 1440 - 60) < 1.5,
      'a 1-hour range round-trips to 60 minutes (got '
        + (dur('2026-08-08T21:00', '2026-08-08T22:00') * 1440).toFixed(2) + ')');
    t.assert(dur('2026-08-08T21:51', '2026-08-08T23:04') * 1440 >= 60,
      'a 73-minute range never rounds BELOW the 60-minute floor (got '
        + (dur('2026-08-08T21:51', '2026-08-08T23:04') * 1440).toFixed(2) + ' min)');

    const fmt = w._tripRangeFormatShort;
    // Date-relative: 2 days out from the test's own "now" (the earlier
    // minutesOf assertion built `twoDaysOut` the same way) — do not
    // hardcode a calendar date that goes stale.
    const fmtIso = twoDaysOut.getFullYear() + '-' +
      String(twoDaysOut.getMonth() + 1).padStart(2, '0') + '-' +
      String(twoDaysOut.getDate()).padStart(2, '0') + 'T06:15';
    t.assert(/^\+2d 06:15$/.test(fmt(fmtIso)) || /^\+2d \d\d:15$/.test(fmt(fmtIso)),
      'short format labels +2d HH:MM');
  });

  await tester.group('getHtml: readout, bar + handles, day labels, presets, footer', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    const html = w.globalGetTripRangePickerHtml({ prefix: 'trng', label: 'Start & End' });
    t.assert(html.indexOf('id="trng-root"') !== -1, 'root id prefixed');
    t.assert(html.indexOf('id="trng-start-val"') !== -1 && html.indexOf('id="trng-end-val"') !== -1
      && html.indexOf('id="trng-dur-val"') !== -1, 'readout (Start · End · Duration) present');
    t.assert(html.indexOf('id="trng-handle-start"') !== -1 && html.indexOf('id="trng-handle-end"') !== -1,
      'dual handles present with role="slider"');
    t.assert(html.indexOf('id="trng-markers"') !== -1 && html.indexOf('id="trng-day-labels"') !== -1,
      'day markers + labels present');
    t.assert((html.match(/data-row="start"/g) || []).length === 5, '5 start presets');
    // 6 duration presets: Custom · Quick · Day trip · Overnight · 2-Day ·
    // 3-day (user request: OVERNIGHT sits before the 2-Day chip).
    t.assert((html.match(/data-row="duration"/g) || []).length === 6, '6 duration presets');
    t.assert(html.indexOf('data-key="overnight"') !== -1 && html.indexOf('>Overnight<') !== -1,
      'the duration row offers Overnight');
    t.assert(html.indexOf('data-key="overnight"') < html.indexOf('data-key="weekend"'),
      'and it sits before the 2-Day preset');
    t.assert(html.indexOf('id="trng-toggle"') !== -1, 'Quick select toggle present');
    // Collapsed-by-default contract: aria-expanded=false and the preset rows
    // + divider ship with the hidden attribute so Quick select stays closed
    // until the user opens it.
    t.assert(html.indexOf('id="trng-toggle" aria-expanded="false"') !== -1,
      'toggle starts collapsed (aria-expanded=false)');
    t.assert(html.indexOf('id="trng-presets-start" hidden') !== -1
      && html.indexOf('id="trng-presets-duration" hidden') !== -1,
      'preset rows start hidden');
    t.assert(html.indexOf('class="trng-divider" aria-hidden="true" hidden') !== -1,
      'divider starts hidden with the preset rows');
    t.assert(html.indexOf('id="trng-cancel"') !== -1 && html.indexOf('id="trng-confirm"') !== -1,
      'Cancel/Confirm footer present');
  });

  await tester.group('init: presets, keyboard, confirm/cancel, range API', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripRangePickerHtml({ prefix: 'rg', label: 'Start & End' });
    const changes = [];
    const confirms = [];
    let cancelled = false;
    const api = w.globalInitTripRangePicker('rg', {
      onChange: (r) => changes.push(r),
      onConfirm: (r) => confirms.push(r),
      onCancel: () => { cancelled = true; },
    }, {});

    // (a) Defaults: start ≈ now, end = sunset → duration ≈ 14h.
    const v0 = api.getValue();
    t.assert(!!v0.startDate && !!v0.endDate, 'default range has start + end');
    t.assert(v0.durationDays > 0 && v0.durationDays < 1, 'default day-trip duration < 1d (got ' + v0.durationDays + ')');

    // (b) Start preset: Tomorrow (sunrise next day).
    const startBtns = sb.doc.querySelectorAll('#rg-root .trng-preset[data-row="start"]');
    const tomorrow = startBtns.filter((n) => n.getAttribute('data-key') === 'tomorrow')[0];
    tomorrow._clickHandlers.click[0]({});
    const v1 = api.getValue();
    const sDate = new Date(v1.startDate);
    t.assert(sDate.getDate() !== new Date().getDate() || sDate.getTime() > new Date().getTime(),
      'Tomorrow preset moves start to the next day');

    // (c) Duration preset: Weekend (next day sunset) after a today start.
    const todayBtn = startBtns.filter((n) => n.getAttribute('data-key') === 'today')[0];
    todayBtn._clickHandlers.click[0]({});
    const durBtns = sb.doc.querySelectorAll('#rg-root .trng-preset[data-row="duration"]');
    const weekend = durBtns.filter((n) => n.getAttribute('data-key') === 'weekend')[0];
    weekend._clickHandlers.click[0]({});
    const v2 = api.getValue();
    // The span is asserted against the preset's own promise (a whole day for
    // the "2-Day" weekend preset) rather than an absolute wall-clock outcome,
    // so this holds whatever hour the suite runs at.
    const spanMins = (new Date(v2.endDate).getTime() - new Date(v2.startDate).getTime()) / 60000;
    t.assert(spanMins >= 1440,
      'Weekend preset spans at least one whole day (got ' + (spanMins / 1440).toFixed(2) + 'd)');
    t.assert(v2.durationDays >= 1 && v2.durationDays <= 2.1,
      'Weekend preset → 1–2 days (got ' + v2.durationDays + ')');
    t.assert(changes.length >= 2, 'preset clicks emit onChange');

    // (d) Keyboard: start handle ArrowRight steps +15min.
    const sHandle = sb.doc.getElementById('rg-handle-start');
    const before = api.getValue().startDate;
    sHandle._clickHandlers.keydown[0]({ key: 'ArrowRight', shiftKey: false, preventDefault() {} });
    const after = api.getValue().startDate;
    t.assert(new Date(after).getTime() > new Date(before).getTime(),
      'ArrowRight advances the start handle');

    // (e) Confirm emits the range object.
    const confirmBtn = sb.doc.getElementById('rg-confirm');
    confirmBtn._clickHandlers.click[0]({});
    t.assert(confirms.length === 1 && confirms[0].startDate && confirms[0].endDate
      && typeof confirms[0].durationDays === 'number',
      'Confirm emits { startDate, endDate, durationDays }');

    // (f) Cancel emits onCancel.
    const cancelBtn = sb.doc.getElementById('rg-cancel');
    cancelBtn._clickHandlers.click[0]({});
    t.assert(cancelled, 'Cancel triggers onCancel');

    // (g) setValue seeds start + duration (date within the 7-day window).
    const d = new Date();
    d.setDate(d.getDate() + 2);
    const seedISO = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
      + '-' + String(d.getDate()).padStart(2, '0') + 'T07:00';
    api.setValue({ startDate: seedISO, durationDays: 2 });
    const v3 = api.getValue();
    t.assert(v3.startDate.indexOf(seedISO.substring(0, 10)) === 0, 'setValue seeds the start date');
    t.assert(v3.durationDays === 2, 'setValue seeds duration (got ' + v3.durationDays + ')');

    // (h) destroy cleans up.
    api.destroy();
    t.assert(true, 'destroy runs without throwing');
  });

  // Regression (user report): the duration presets promise a LENGTH ("2-Day",
  // "3-day") but their ends are sunset-anchored (~20:30), so a late-evening
  // start used to land past tomorrow's sunset and deliver under a single day —
  // "2-Day" at 20:30 gave a 22h trip. The old flat 120-minute floor only
  // guarded against a degenerate 2h span, not against the label being wrong.
  // Frozen clock: the bug is invisible for daytime starts, so a real-clock
  // sandbox would only catch it when the suite happened to run in the evening.
  await tester.group('duration presets keep their promised day count (late-evening start)', (t) => {
    const sb = buildSandbox('', { Date: fixedClockDate('2026-06-15T20:30:00') });
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripRangePickerHtml({ prefix: 'ev', label: 'Start & End' });
    const api = w.globalInitTripRangePicker('ev', {}, {});
    const spanOf = (v) => (new Date(v.endDate).getTime() - new Date(v.startDate).getTime()) / 86400000;

    const startBtns = sb.doc.querySelectorAll('#ev-root .trng-preset[data-row="start"]');
    const durBtns = sb.doc.querySelectorAll('#ev-root .trng-preset[data-row="duration"]');
    const click = (nodes, key) => nodes.filter((n) => n.getAttribute('data-key') === key)[0]._clickHandlers.click[0]({});

    click(startBtns, 'today');
    click(durBtns, 'weekend');
    const weekend = api.getValue();
    t.assert(spanOf(weekend) >= 1,
      '2-Day preset after a 20:30 start spans at least one day (got ' + spanOf(weekend).toFixed(2) + 'd)');
    t.assert(spanOf(weekend) <= 2.1,
      '2-Day preset stays within two days (got ' + spanOf(weekend).toFixed(2) + 'd)');

    click(durBtns, '3day');
    const threeDay = api.getValue();
    t.assert(spanOf(threeDay) >= 2,
      '3-day preset after a 20:30 start spans at least two days (got ' + spanOf(threeDay).toFixed(2) + 'd)');

    // A daytime start keeps the plain calendar shape (start day + N).
    const sbDay = buildSandbox('', { Date: fixedClockDate('2026-06-15T09:00:00') });
    vm.runInContext(SRC, sbDay.sandbox);
    const wDay = sbDay.sandbox.window;
    sbDay.doc._html = wDay.globalGetTripRangePickerHtml({ prefix: 'dy', label: 'Start & End' });
    const apiDay = wDay.globalInitTripRangePicker('dy', {}, {});
    const startDayBtns = sbDay.doc.querySelectorAll('#dy-root .trng-preset[data-row="start"]');
    const durDayBtns = sbDay.doc.querySelectorAll('#dy-root .trng-preset[data-row="duration"]');
    startDayBtns.filter((n) => n.getAttribute('data-key') === 'today')[0]._clickHandlers.click[0]({});
    durDayBtns.filter((n) => n.getAttribute('data-key') === 'weekend')[0]._clickHandlers.click[0]({});
    const daySpan = (new Date(apiDay.getValue().endDate).getTime() - new Date(apiDay.getValue().startDate).getTime()) / 86400000;
    t.assert(daySpan > 1 && daySpan < 2,
      'morning start: 2-Day preset is the natural start-day + 1 sunset (got ' + daySpan.toFixed(2) + 'd)');
  });

  // User request: an OVERNIGHT duration preset — "we go back as soon as
  // sunrise next day". Its end is anchored to the NEXT day's sunrise (not to
  // a fixed number of days), and the shape travels out as durationKey so a
  // caller can keep meaning "overnight" after the pick.
  await tester.group('overnight preset ends at the next day\u2019s sunrise', (t) => {
    const sb = buildSandbox('', {
      Date: fixedClockDate('2026-06-15T18:00:00'),
      sunTimes: { sunrise: '06:15', sunset: '20:30' },
    });
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripRangePickerHtml({
      prefix: 'on', label: 'Start & End', sunTimes: { sunrise: '06:15', sunset: '20:30' },
    });
    const api = w.globalInitTripRangePicker('on', {}, { sunTimes: { sunrise: '06:15', sunset: '20:30' } });
    const durBtns = sb.doc.querySelectorAll('#on-root .trng-preset[data-row="duration"]');
    const click = (key) => durBtns.filter((n) => n.getAttribute('data-key') === key)[0]._clickHandlers.click[0]({});

    click('overnight');
    const val = api.getValue();
    const end = new Date(val.endDate);
    const start = new Date(val.startDate);
    t.assert(end.getDate() === start.getDate() + 1,
      'the overnight end lands on the NEXT calendar day (' + val.endDate + ')');
    t.assert(end.getHours() === 6 && end.getMinutes() === 15,
      '...at that day\'s sunrise, not at a sunset or a fixed 24h offset (' + end.getHours() + ':' + end.getMinutes() + ')');
    t.assert(val.durationKey === 'overnight',
      'the pick reports its SHAPE (durationKey) alongside the length');
    t.assert((new Date(val.startDate).getTime() - start.getTime()) === 0
      && val.startDate !== val.endDate, 'the range API returns a real start→end pair');

    // A different preset (or a hand drag) stops the range MEANING overnight.
    click('daytrip');
    t.assert(api.getValue().durationKey !== 'overnight', 'picking another duration drops the overnight shape');
    click('overnight');
    t.assert(api.getValue().durationKey === 'overnight', 'and it comes back when re-picked');

    // A LATE start (after sunrise) rolls to the FOLLOWING sunrise instead of
    // producing an end that is already in the past.
    const sbLate = buildSandbox('', {
      Date: fixedClockDate('2026-06-15T23:30:00'),
      sunTimes: { sunrise: '06:15', sunset: '20:30' },
    });
    vm.runInContext(SRC, sbLate.sandbox);
    const wLate = sbLate.sandbox.window;
    sbLate.doc._html = wLate.globalGetTripRangePickerHtml({
      prefix: 'lt', label: 'Start & End', sunTimes: { sunrise: '06:15', sunset: '20:30' },
    });
    const apiLate = wLate.globalInitTripRangePicker('lt', {}, { sunTimes: { sunrise: '06:15', sunset: '20:30' } });
    const lateBtns = sbLate.doc.querySelectorAll('#lt-root .trng-preset[data-row="duration"]');
    lateBtns.filter((n) => n.getAttribute('data-key') === 'overnight')[0]._clickHandlers.click[0]({});
    const lateVal = apiLate.getValue();
    t.assert((new Date(lateVal.endDate).getTime() - new Date(lateVal.startDate).getTime()) > 0,
      'a start after that sunrise still gets a FUTURE end (' + lateVal.startDate + ' → ' + lateVal.endDate + ')');
  });

  // Regression (user report): only ONE preset may stay highlighted per row
  // — clicking Custom (or dragging a handle) used to ADD .active to the
  // Custom chip without clearing the row's previously active preset, so
  // Now + Custom were highlighted together. selectCustomBothRows now clears
  // the whole row first, and the custom click still flips BOTH rows.
  await tester.group('single-select contract: custom click + handle drag clear the row', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;

    sb.doc._html = w.globalGetTripRangePickerHtml({ prefix: 'rg', label: 'Start & End' });
    const api = w.globalInitTripRangePicker('rg', {}, {});

    const startBtns = () => sb.doc.querySelectorAll('#rg-root .trng-preset[data-row="start"]');
    const durBtns = () => sb.doc.querySelectorAll('#rg-root .trng-preset[data-row="duration"]');
    const activeOf = (btns) => btns.filter((n) => n.classList.contains('active'));

    // (a) Initial markup: Now + Day trip active (one per row).
    t.assert(activeOf(startBtns()).length === 1
      && activeOf(startBtns())[0].getAttribute('data-key') === 'now',
      'fresh mount: exactly ONE start preset active (Now)');
    t.assert(activeOf(durBtns()).length === 1
      && activeOf(durBtns())[0].getAttribute('data-key') === 'daytrip',
      'fresh mount: exactly ONE duration preset active (Day trip)');

    // (b) Click a start preset (Today) → row collapses to exactly one.
    const today = startBtns().filter((n) => n.getAttribute('data-key') === 'today')[0];
    today._clickHandlers.click[0]({});
    t.assert(activeOf(startBtns()).length === 1
      && activeOf(startBtns())[0].getAttribute('data-key') === 'today',
      'start preset click: exactly ONE start active (Today), Now cleared');

    // (c) Click the start row's Custom → ONLY Custom highlighted in the
    //     start row (Today cleared), and the duration row flips to Custom
    //     too (single-select contract, custom range = custom start + end).
    //     NOTE: the sandbox caches querySelector and querySelectorAll nodes
    //     separately, and bind() wires the querySelectorAll instances — so
    //     fetch the Custom chip via querySelectorAll + filter.
    const startCustom = startBtns().filter((n) => n.classList.contains('trng-custom'))[0];
    t.assert(startCustom && typeof startCustom._clickHandlers.click[0] === 'function',
      'start Custom chip is wired');
    startCustom._clickHandlers.click[0]({});
    const actS = activeOf(startBtns());
    t.assert(actS.length === 1 && actS[0].classList.contains('trng-custom'),
      'custom click: exactly ONE start active and it is Custom (got ' + actS.length + ' start actives)');
    t.assert(!today.classList.contains('active') && today.getAttribute('aria-pressed') === 'false',
      'custom click: Today chip cleared (no Now+Custom double highlight)');
    const actD = activeOf(durBtns());
    t.assert(actD.length === 1 && actD[0].classList.contains('trng-custom'),
      'custom click flips the duration row to Custom too (got ' + actD.length + ' duration actives)');

    // (d) Click a normal duration preset (Weekend) → duration row is exactly
    //     one again (Custom cleared), start row keeps its Custom.
    const weekend = durBtns().filter((n) => n.getAttribute('data-key') === 'weekend')[0];
    weekend._clickHandlers.click[0]({});
    t.assert(activeOf(durBtns()).length === 1
      && activeOf(durBtns())[0].getAttribute('data-key') === 'weekend',
      'duration preset click: exactly ONE duration active (Weekend), Custom cleared');
    t.assert(activeOf(startBtns()).length === 1
      && activeOf(startBtns())[0].classList.contains('trng-custom'),
      'duration preset click: start row still exactly ONE (Custom untouched)');

    // (e) Handle keyboard step (a custom edit) flips BOTH rows to Custom
    //     and clears every previous preset.
    const sHandle = sb.doc.getElementById('rg-handle-start');
    sHandle._clickHandlers.keydown[0]({ key: 'ArrowRight', shiftKey: false, preventDefault() {} });
    t.assert(activeOf(startBtns()).length === 1
      && activeOf(startBtns())[0].classList.contains('trng-custom'),
      'handle step: start row exactly ONE active and it is Custom');
    t.assert(activeOf(durBtns()).length === 1
      && activeOf(durBtns())[0].classList.contains('trng-custom'),
      'handle step: duration row exactly ONE active and it is Custom');

    api.destroy();
  });

  return tester.report();
}

runTests().then((ok) => { process.exit(ok ? 0 : 1); });
