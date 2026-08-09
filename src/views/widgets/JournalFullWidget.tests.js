/**
 * JournalFullWidget.tests.js — Journal sidebar inspector panel tests.
 *
 * Run:    node src/views/widgets/JournalFullWidget.tests.js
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
  return src.replace(/^\s*import\s+[^;]+;\s*$/gm, '').replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'JournalFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _textByFingerprint: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); this._textByFingerprint = {}; },
    querySelector(selector) {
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
    querySelectorAll(selector) { return []; },
    _mkNode(fp) {
      const self = this;
      const node = {
        _text: self._textByFingerprint[fp] || '',
        set textContent(v) { self._textByFingerprint[fp] = String(v); },
        get textContent() { return self._textByFingerprint[fp] || ''; },
        set innerHTML(v) { self._textByFingerprint[fp] = String(v); },
        get innerHTML() { return self._textByFingerprint[fp] || ''; },
        style: {},
        addEventListener: function() {},
        classList: { add() {}, remove() {}, contains() { return false; } },
        setAttribute: function() {},
        getAttribute: function() { return null; },
        // Wiring walks from the panel node into children; delegate back to
        // the slot so #id / data-bind lookups resolve against the rendered HTML.
        querySelector(sel) { return self.querySelector(sel); },
        querySelectorAll() { return []; },
      };
      return node;
    },
  };
  return slot;
}

function buildSandbox(opts) {
  opts = opts || {};
  const doc = {
    getElementById: function() { return null; },
    querySelector: function() { return null; },
    querySelectorAll: function() { return []; },
    // _injectCSS() appends a <style> element on mount — the harness must
    // provide createElement + head.appendChild or mount crashes.
    createElement: function() { return { textContent: '', setAttribute: function() {} }; },
    head: { appendChild: function() {} },
  };
  const win = {
    console: console,
    atReadJournalNotes: opts.atReadJournalNotes || function() { return []; },
    atWriteJournalNotes: opts.atWriteJournalNotes || function() {},
    atFormatJournalTime: opts.atFormatJournalTime || function(iso) { return iso; },
    atRenderLatestNote: opts.atRenderLatestNote || null,
  };
  const sb = {
    console: console,
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    document: doc,
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('JournalFullWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'no import statements');
    t.assert(/window\.mountJournalFull\s*=/.test(mjsSrc), 'mount attached');
    t.assert(/window\.unmountJournalFull\s*=/.test(mjsSrc), 'unmount attached');
    t.assert(/WidgetRegistry\.register\('JournalFull'/.test(mjsSrc), 'WidgetRegistry.register called');
  });

  await tester.group('mount renders card markup', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountJournalFull(slot);
    t.assert(slot._innerHTML.indexOf('Quick Note') !== -1, 'renders input card');
    t.assert(slot._innerHTML.indexOf("Today's Notes") !== -1, 'renders notes timeline card');
  });

  await tester.group('Trip Log card renders 6 rated fields + save control', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountJournalFull(slot);
    t.assert(slot._innerHTML.indexOf('id="jf-log-card"') !== -1, 'renders Trip Log card');
    t.assert(slot._innerHTML.indexOf('Trip Log') !== -1, 'renders Trip Log title');
    const rowCount = (slot._innerHTML.match(/class="jf-log-row"/g) || []).length;
    t.assert(rowCount === 6, 'exactly 6 rated fields (vibe/comfort/forecast/gear/terrain/nav), got ' + rowCount);
    const chipCount = (slot._innerHTML.match(/class="jf-rate-chip"/g) || []).length;
    t.assert(chipCount === 30, '6 fields × 5 rating chips = 30, got ' + chipCount);
    t.assert(slot._innerHTML.indexOf('id="jf-log-save"') !== -1, 'renders Save log button');
  });

  await tester.group('ratings strip renders for rated notes, absent otherwise', (t) => {
    const rated = [{ text: 'Summit day', createdAt: new Date().toISOString(), mood: '😊', ratings: { vibe: 4, gear: 2 } }];
    const sb = buildSandbox({ atReadJournalNotes: function() { return rated; } });
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountJournalFull(slot);
    t.assert(slot._innerHTML.indexOf('jf-ratings') !== -1, 'rated note shows ratings strip in timeline');
    t.assert(slot._innerHTML.indexOf('jf-rating-dots') !== -1, 'ratings strip contains dot markers');

    const plain = [{ text: 'Plain note', createdAt: new Date().toISOString(), mood: '😊' }];
    const sb2 = buildSandbox({ atReadJournalNotes: function() { return plain; } });
    vm.runInContext(stripEsm(mjsSrc), sb2.sandbox);
    const slot2 = buildMockSlot();
    sb2.sandbox.window.mountJournalFull(slot2);
    t.assert(slot2._innerHTML.indexOf('jf-ratings') === -1, 'unrated note renders no ratings strip');
  });

  await tester.group('unmount clears the slot', (t) => {
    const sb = buildSandbox({});
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountJournalFull(slot);
    t.assert(slot._innerHTML.length > 0, 'precondition');
    sb.sandbox.window.unmountJournalFull(slot);
    t.assert(slot._innerHTML === '', 'slot cleared');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
