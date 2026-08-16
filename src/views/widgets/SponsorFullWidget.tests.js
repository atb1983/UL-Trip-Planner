/**
 * SponsorFullWidget.tests.js — Right-Panel Inspector "Sponsored Gear" Widget tests.
 * =================================================================================
 * Run: node src/views/widgets/SponsorFullWidget.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log('\n' + name);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; }
    else { this.failed++; this.failures.push(msg); console.log('  ✗ ' + msg); }
  }
  report() {
    console.log('\n' + this.passed + ' passed, ' + this.failed + ' failed');
    if (this.failed > 0) this.failures.forEach(f => console.log('  - ' + f));
    return this.failed === 0;
  }
}

function stripEsm(src) {
  return src
    .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
    .replace(/^\s*export\s+/gm, '');
}

const WIDGET_DIR = path.join(__dirname);
const mjsSrc = fs.readFileSync(path.join(WIDGET_DIR, 'SponsorFullWidget.mjs'), 'utf8');

function buildMockSlot() {
  const slot = {
    id: 'at-insp-sponsor-slot',
    _innerHTML: '',
    _attrs: {},
    _handlers: {},
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    getAttribute(k) { return this._attrs[k] || null; },
    setAttribute(k, v) { this._attrs[k] = String(v); },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
    removeAttribute(k) { delete this._attrs[k]; },
    addEventListener(type, fn) {
      if (!this._handlers[type]) this._handlers[type] = [];
      this._handlers[type].push(fn);
    },
    querySelector(sel) {
      if (sel === '#sp-full-card') {
        return {
          _styles: {},
          _html: '',
          style: { setProperty(k, val) { this[k] = val; } },
          get innerHTML() { return this._html; },
          set innerHTML(val) { this._html = String(val); }
        };
      }
      return null;
    },
    querySelectorAll() { return []; },
  };
  return slot;
}

function buildSandbox() {
  const win = {
    console: console,
    WidgetRegistry: {
      register: function () {},
      has: function () { return false; }
    }
  };
  const sb = {
    console: console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    document: {},
    window: win,
    Date: Date,
  };
  vm.createContext(sb);
  return { sandbox: sb };
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('SponsorFullWidget.mjs: static source check', (t) => {
    t.assert(/window\.mountSponsorFull\s*=/.test(mjsSrc), 'mountSponsorFull attached to window');
    t.assert(/window\.unmountSponsorFull\s*=/.test(mjsSrc), 'unmountSponsorFull attached to window');
    t.assert(mjsSrc.includes('sp-full-spotlight-card'), 'uses spotlight card class');
    t.assert(mjsSrc.includes('sp-full-stage'), 'has dedicated 3D product stage');
    t.assert(mjsSrc.includes('sp-full-glow'), 'has ambient glow');
    t.assert(mjsSrc.includes('sp-full-specs'), 'has specs matrix grid');
  });

  await tester.group('mountSponsorFull renders spotlight card with stage and specs', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorFull(slot);
    t.assert(slot._innerHTML.includes('sp-full-widget'), 'renders full widget container');
    t.assert(slot._innerHTML.includes('sp-full-spotlight-card'), 'renders spotlight card');
    t.assert(slot._innerHTML.includes('sp-full-nav-btn'), 'renders navigation buttons');
    t.assert(slot._innerHTML.includes('sp-full-dot'), 'renders slide indicator dots');
    t.assert(slot.getAttribute('data-sp-full-key'), 'stores slot key attribute');
  });

  await tester.group('unmountSponsorFull clears slot', (t) => {
    const sb = buildSandbox();
    vm.runInContext(stripEsm(mjsSrc), sb.sandbox);
    const slot = buildMockSlot();
    sb.sandbox.window.mountSponsorFull(slot);
    t.assert(slot._innerHTML.length > 0, 'mount populated slot');
    sb.sandbox.window.unmountSponsorFull(slot);
    t.assert(slot._innerHTML === '', 'unmount cleared slot');
  });

  return tester.report();
}

runTests()
  .then(function (ok) { process.exit(ok ? 0 : 1); })
  .catch(function (err) { console.error('Test runner crashed:', err); process.exit(2); });
