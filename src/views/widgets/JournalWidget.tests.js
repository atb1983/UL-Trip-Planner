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
    querySelectorAll() { return []; },
    querySelector() { return null; }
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
      createElement() { return { setAttribute() {}, textContent: '' }; },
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
    t.assert(!/^\s*import\s+/m.test(mjsSrc), 'has no ESM import statements');
    t.assert(/window\.mountJournalWidget\s*=/.test(mjsSrc), 'mount function attached to window.mountJournalWidget');
    t.assert(/WidgetRegistry\.register\('Journal'/.test(mjsSrc), 'registered as Journal in WidgetRegistry');
  });

  await tester.group('mountJournalWidget: renders day nav, sections, and moments', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot);
    const html = slot._innerHTML;

    t.assert(html.indexOf('Journal') !== -1, 'renders Journal title');
    t.assert(html.indexOf('journal-day-nav') !== -1, 'renders day nav');
    t.assert(html.indexOf('Entry Title') !== -1, 'renders title section');
    t.assert(html.indexOf('Mood') !== -1, 'renders mood section');
    t.assert(html.indexOf('Moments') !== -1, 'renders trail moments section');
    t.assert(html.indexOf('Reflections') !== -1 || html.indexOf('Notes') !== -1, 'renders notes section');
    t.assert(html.indexOf('Crew') !== -1, 'renders crew section');
    t.assert(html.indexOf('Hydration') !== -1, 'renders hydration section');
    t.assert(html.indexOf('Gear') !== -1, 'renders gear section');
    t.assert(html.indexOf('Links') !== -1 || html.indexOf('Photos') !== -1, 'renders links section');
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
