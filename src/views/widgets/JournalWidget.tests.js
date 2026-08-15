/**
 * JournalWidget.tests.js — Unit tests for the main canvas Trip Journal widget.
 *
 * Run: node src/views/widgets/JournalWidget.tests.js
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
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const mjsSrc = fs.readFileSync(path.join(__dirname, 'JournalWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    _innerHTML: '',
    _listeners: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    addEventListener(type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    },
    dispatchEvent(event) {
      const fns = this._listeners[event.type] || [];
      fns.forEach(fn => fn(event));
    },
    querySelectorAll(sel) {
      return [];
    },
    querySelector(sel) {
      return null;
    }
  };
  return slot;
}

function buildSandbox(storage) {
  storage = storage || {};
  const win = {
    localStorage: {
      getItem(k) { return storage[k] || null; },
      setItem(k, v) { storage[k] = String(v); },
      removeItem(k) { delete storage[k]; }
    },
    WidgetRegistry: { register() {} },
    console: console,
  };
  const sb = {
    console: console,
    document: {
      querySelector() { return null; },
      createElement() { return { setAttribute() {}, textContent: '', appendChild() {}, remove() {} }; },
      head: { appendChild() {} }
    },
    window: win,
  };
  const ctx = vm.createContext(sb);
  return ctx;
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('JournalWidget.mjs: static source check', (t) => {
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'has no ESM import statements for legacy inlining');
    t.assert(/window\.mountJournalWidget\s*=/.test(mjsSrc), 'mount function attached to window.mountJournalWidget');
    t.assert(/WidgetRegistry\.register\('Journal'/.test(mjsSrc), 'registered as Journal in WidgetRegistry');
  });

  await tester.group('mountJournalWidget: progressive disclosure with mini-TOC and one-tap chips', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot);
    const html = slot._innerHTML;

    t.assert(html.indexOf('jw-mini-toc-bar') !== -1, 'renders sticky mini-TOC navigation bar');
    t.assert(html.indexOf('data-toc-target') !== -1, 'TOC buttons have data-toc-target links');
    t.assert(html.indexOf('jw-quick-moment-chips') !== -1, 'renders one-tap quick moment chips');
    t.assert(html.indexOf('data-quick-moment') !== -1, 'chips have data-quick-moment targets');
    t.assert(html.indexOf('jw-sec-core') !== -1, 'renders core cards');
    t.assert(html.indexOf('jw-sec-moments') !== -1, 'renders moments section');
    t.assert(html.indexOf('jw-sec-activity') !== -1, 'renders activity section');
    t.assert(html.indexOf('jw-sec-gear') !== -1, 'renders gear section');
    t.assert(html.indexOf('jw-sec-crew') !== -1, 'renders crew section');
    t.assert(html.indexOf('jw-sec-hydration') !== -1, 'renders hydration section');
    t.assert(html.indexOf('jw-sec-weather') !== -1, 'renders weather section');
    t.assert(html.indexOf('jw-sec-links') !== -1, 'renders links section');
    t.assert(html.indexOf('jw-sec-reflections') !== -1, 'renders story reflections section');
    t.assert(html.indexOf('data-j-toggle') !== -1, 'has data-j-toggle for event delegation');
  });

  await tester.group('unmountJournalWidget: clears innerHTML', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'has content when mounted');

    sb.window.unmountJournalWidget(slot);
    t.assert(slot.innerHTML === '', 'cleared after unmount');
  });

  const ok = tester.report();
  if (!ok) process.exit(1);
}

runTests();
