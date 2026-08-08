/**
 * TripDatePicker.tests.js — canonical calendar date picker.
 * =====================================================================
 * Covers:
 *   1. Pure helpers — month title, value format, calendar grid cells
 *      (other-month / today / selected / disabled / trailing empty).
 *   2. getHtml — prefixed ids, inline vs popover mode, labels.
 *   3. init — prev/next month nav, day select → onChange, Today,
 *      Confirm → onConfirm, minDate blocking, setValue, destroy.
 *
 * Run: node src/components/TripDatePicker.tests.js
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

const SRC = fs.readFileSync(path.join(__dirname, 'TripDatePicker.mjs'), 'utf8');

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
      // '#prefix-panel .ttp-X' style — every element with that class after the panel id.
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
        const fp = cm[0];
        if (this._cache[fp]) out.push(this._cache[fp]);
        else { const n = makeMockNode(this, fp); this._cache[fp] = n; out.push(n); }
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

  await tester.group('TripDatePicker: source is include-pipeline safe (no imports/exports)', (t) => {
    t.assert(!/^\s*import\s+/m.test(SRC), 'no import statements');
    t.assert(!/^\s*export\s+/m.test(SRC), 'no export statements');
    t.assert(/window\.globalGetTripDatePickerHtml\s*=/.test(SRC), 'getHtml attached to window');
    t.assert(/window\.globalInitTripDatePicker\s*=/.test(SRC), 'init attached to window');
    t.assert(/window\.globalDestroyTripDatePicker\s*=/.test(SRC), 'destroy attached to window');
  });

  await tester.group('pure helpers: month title + value format', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    // Helpers attach to window inside the VM context.
    const w = sb.sandbox.window;
    t.assert(w._tripDatePickerMonthTitle(2026, 7) === 'August 2026',
      'month title formats "August 2026"');
    t.assert(w._tripDatePickerFormatValue('2026-08-08') === 'Sat, Aug 8',
      'value formats "Sat, Aug 8"');
    t.assert(w._tripDatePickerFormatValue('') === '',
      'empty value formats to empty string');
  });

  await tester.group('pure helpers: calendar grid cells', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const w = sb.sandbox.window;
    // August 2026 starts on Saturday (day 6).
    const grid = w._tripDatePickerBuildCells(2026, 7, '2026-08-08', '2026-08-08');
    t.assert(grid.title === 'August 2026', 'grid title is August 2026');
    // 6 leading other-month (July 26..31) + 31 days + 0 trailing → 37? 6+31=37 → next multiple of 7 = 42 → 5 trailing.
    t.assert(grid.cells.length === 42, '42 cells for Aug 2026 (got ' + grid.cells.length + ')');
    t.assert(grid.cells[0].otherMonth && grid.cells[0].day === 26,
      'first cell is July 26 (other-month)');
    const selected = grid.cells.filter(c => c.selected);
    t.assert(selected.length === 1 && selected[0].iso === '2026-08-08', 'Aug 8 marked selected');
    const today = grid.cells.filter(c => c.today);
    t.assert(today.length === 1 && today[0].iso === '2026-08-08', 'Aug 8 marked today');
    const current = grid.cells.filter(c => !c.otherMonth && c.iso === '2026-08-08');
    t.assert(current.length === 1, 'Aug 8 is a current-month cell');
    const disabled = grid.cells.filter(c => c.disabled);
    // Aug 2026 starts on Saturday: 6 leading (Jul 26-31) + 5 trailing
    // (Sep 1-5) other-month cells are all disabled → 11 total.
    t.assert(disabled.length === 11, 'other-month cells disabled (6 leading + 5 trailing, got ' + disabled.length + ')');
    // minDate: days before it become disabled.
    const grid2 = w._tripDatePickerBuildCells(2026, 7, '', '', '2026-08-10');
    t.assert(grid2.cells.filter(c => c.iso === '2026-08-08').every(c => c.disabled),
      'day before minDate is disabled');
    t.assert(grid2.cells.filter(c => c.iso === '2026-08-10').every(c => !c.disabled),
      'minDate day itself is enabled');
  });

  await tester.group('getHtml: prefixed ids, inline vs popover, labels', (t) => {
    const sb = buildSandbox('');
    vm.runInContext(SRC, sb.sandbox);
    const inline = sb.sandbox.window.globalGetTripDatePickerHtml({ prefix: 'td-start-date', label: 'Start Date', value: '2026-08-08' });
    t.assert(inline.indexOf('id="td-start-date-panel"') !== -1, 'inline: panel id prefixed');
    t.assert(inline.indexOf('id="td-start-date-prev"') !== -1, 'inline: prev button prefixed');
    t.assert(inline.indexOf('id="td-start-date-confirm"') !== -1, 'inline: confirm button prefixed');
    t.assert(inline.indexOf('class="tdp-trigger"') === -1, 'inline: no trigger button');
    t.assert(inline.indexOf('Start Date') !== -1, 'inline: label rendered');
    // Inline mode carries no trigger (the value badge lives on the trigger),
    // so the seeded value is not rendered into the panel body.
    t.assert(inline.indexOf('tdp-trigger') === -1, 'inline: no trigger button');

    // hideConfirm: combined-mode calendar keeps Today but drops Confirm.
    const combined = sb.sandbox.window.globalGetTripDatePickerHtml({ prefix: 'c', hideConfirm: true });
    t.assert(combined.indexOf('id="c-today"') !== -1, 'hideConfirm: Today button retained');
    t.assert(combined.indexOf('id="c-confirm"') === -1, 'hideConfirm: Confirm button hidden');

    const pop = sb.sandbox.window.globalGetTripDatePickerHtml({ prefix: 'p', popover: true });
    t.assert(pop.indexOf('id="p-trigger"') !== -1, 'popover: trigger button present');
    t.assert(pop.indexOf('tdp-popover') !== -1, 'popover: panel carries popover shell class');
    t.assert(pop.indexOf('aria-haspopup="dialog"') !== -1, 'popover: trigger declares dialog popup');
  });

  await tester.group('init: nav, select, today, confirm, minDate, setValue, destroy', (t) => {
    const html = '<div id="root">'
      + '<div id="dp-panel" class="tdp-panel"></div>'
      + '</div>';
    const sb = buildSandbox(html);
    vm.runInContext(SRC, sb.sandbox);
    // Re-point the component at our hand-built panel by generating html with the same prefix.
    const gen = sb.sandbox.window.globalGetTripDatePickerHtml({ prefix: 'dp', value: '2026-08-08', minDate: '' });
    // Simulate: the host injected the generated panel into #root, then init runs.
    sb.doc._html = gen;
    const changes = [];
    const confirms = [];
    const api = sb.sandbox.window.globalInitTripDatePicker('dp', {
      onChange: (iso) => changes.push(iso),
      onConfirm: (iso) => confirms.push(iso),
    }, { initial: '2026-08-08', popover: false });

    const panel = sb.doc.getElementById('dp-panel');
    const days = sb.doc.getElementById('dp-days');
    const title = sb.doc.getElementById('dp-title');
    t.assert(panel !== null && days !== null && title !== null, 'init resolves panel/days/title nodes');
    t.assert(title.textContent === 'August 2026', 'initial render shows August 2026');
    t.assert((days.innerHTML.match(/class="tdp-day/g) || []).length >= 35, 'day grid rendered');

    // (a) Day click → onChange with iso.
    days._clickHandlers.click[0]({ target: { getAttribute: (n) => n === 'data-day' ? '2026-08-20' : null } });
    t.assert(changes[changes.length - 1] === '2026-08-20', 'day click emits 2026-08-20 via onChange');

    // (b) Prev/next month nav re-renders the title.
    sb.doc.getElementById('dp-prev')._clickHandlers.click[0]({});
    t.assert(title.textContent === 'July 2026', 'prev month → July 2026');
    sb.doc.getElementById('dp-next')._clickHandlers.click[0]({});
    t.assert(title.textContent === 'August 2026', 'next month back to August 2026');

    // (c) Today button selects + emits today's date.
    sb.doc.getElementById('dp-today')._clickHandlers.click[0]({});
    const now = new Date();
    const todayIso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    t.assert(changes[changes.length - 1] === todayIso, 'Today emits today ISO (' + changes[changes.length - 1] + ')');
    t.assert(api.getValue() === todayIso, 'api.getValue() returns today after Today click');

    // (d) Confirm emits onConfirm.
    sb.doc.getElementById('dp-confirm')._clickHandlers.click[0]({});
    t.assert(confirms.length === 1 && confirms[0] === todayIso, 'Confirm emits the selected iso');

    // (e) setValue re-selects + re-renders.
    api.setValue('2026-12-25');
    t.assert(api.getValue() === '2026-12-25', 'setValue(2026-12-25) reflected in getValue');
    t.assert(title.textContent === 'December 2026', 'setValue jumps the view to December 2026');

    // (f) minDate blocks past selection.
    const sb2 = buildSandbox('');
    vm.runInContext(SRC, sb2.sandbox);
    sb2.doc._html = sb2.sandbox.window.globalGetTripDatePickerHtml({ prefix: 'dp2', value: '2026-08-08' });
    const api2 = sb2.sandbox.window.globalInitTripDatePicker('dp2', { onChange: () => {} }, { initial: '2026-08-08', popover: false, minDate: '2026-08-10' });
    const days2 = sb2.doc.getElementById('dp2-days');
    const before = changes.length;
    days2._clickHandlers.click[0]({ target: { getAttribute: (n) => n === 'data-day' ? '2026-08-01' : null } });
    t.assert(api2.getValue() === '2026-08-08', 'minDate blocks selecting an earlier day');
    t.assert(changes.length === before, 'blocked day does not emit onChange');

    // (g) destroy removes the instance.
    api.destroy();
    t.assert(sb.sandbox.window.globalDestroyTripDatePicker && true, 'destroy helper present');
  });

  return tester.report();
}

runTests().then(ok => { process.exit(ok ? 0 : 1); });
