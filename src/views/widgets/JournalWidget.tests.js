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
    t.assert(mjsSrc.indexOf("else if (typeof window.globalShowConfirmDialogV2 === 'function')") !== -1 &&
      mjsSrc.indexOf('title: \'Complete Trip\'') !== -1, 'the Complete Trip confirm falls back to globalShowConfirmDialogV2 (no silent skip)');
  });

  await tester.group('mountJournalWidget: 1:1 mockup structure with collapsible TOC, trip banner, 1-tap chips, 9 chromatic cards', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'edit' });
    const html = slot._innerHTML;

    t.assert(html.indexOf('trip-name-input') !== -1, 'renders editable trip title input');
    t.assert(html.indexOf('trip-desc-input') !== -1, 'renders editable trip description textarea');
    t.assert(html.indexOf('trip-photo-url-input') !== -1, 'renders editable cover photo url input');
    t.assert(html.indexOf('trip-cover-preview') !== -1, 'renders cover photo preview');
    t.assert(html.indexOf('jw-toc-sidebar-el') !== -1, 'renders chromatic TOC sidebar');
    t.assert(html.indexOf('jw-toc-collapse-btn') !== -1, 'renders collapsible TOC toggle button');
    t.assert(html.indexOf('ql-chips-wrap') !== -1, 'renders 1-tap quick log chips');
    t.assert(html.indexOf('star-picker-grp') !== -1, 'renders accessible star picker group');
    t.assert(html.indexOf('sec-1') !== -1, 'renders sec-1 vibe & rating');
    t.assert(html.indexOf('sec-2') !== -1, 'renders sec-2 activity');
    t.assert(html.indexOf('sec-3') !== -1, 'renders sec-3 moments');
    t.assert(html.indexOf('sec-4') !== -1, 'renders sec-4 crew');
    t.assert(html.indexOf('sec-5') !== -1, 'renders sec-5 links & photos');
    t.assert(html.indexOf('link-provider-select') !== -1, 'renders link provider select');
    t.assert(html.indexOf('link-add-btn') !== -1, 'renders link add button');
    t.assert(html.indexOf('sec-6') !== -1, 'renders sec-6 story');
    t.assert(html.indexOf('sec-7') !== -1, 'renders sec-7 weather');
    t.assert(html.indexOf('sec-8') !== -1, 'renders sec-8 gear delta');
    t.assert(html.indexOf('sec-9') !== -1, 'renders sec-9 hydration');
  });

  await tester.group('mountJournalWidget: mode === summary renders compact read-only summary card', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb);

    const slot = buildMockSlot();
    sb.window.mountJournalWidget(slot, { mode: 'summary' });
    const html = slot._innerHTML;

    t.assert(html.indexOf('journal-summary-card') !== -1, 'renders compact summary card');
    t.assert(html.indexOf('jsc-cover-banner') !== -1, 'renders cover photo banner');
    t.assert(html.indexOf('jsc-days-row') !== -1, 'renders day pills row');
    t.assert(html.indexOf('jsc-sparkline-strip') !== -1, 'renders elevation sparkline strip');
    t.assert(html.indexOf('jsc-highlight-box') !== -1, 'renders highlight quote snippet');
    t.assert(html.indexOf('jsc-metrics-grid') !== -1, 'renders metrics grid');
    t.assert(html.indexOf('jsc-cta-link') !== -1, 'renders inspect in panel CTA');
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
