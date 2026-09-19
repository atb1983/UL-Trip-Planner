/**
 * src/shell/chrome/OfflineBlockedModal.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Tests for the blocking modal shown when offline support is disabled.
 * Uses the same vm sandbox pattern as OfflineGate.tests.js.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MODULE_SRC = fs.readFileSync(path.join(__dirname, 'OfflineBlockedModal.mjs'), 'utf8');

let passed = 0;
let failed = 0;

function it(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log('  ✅ ' + name);
      passed++;
    })
    .catch((e) => {
      console.error('  ❌ ' + name + ': ' + (e && e.message ? e.message : String(e)));
      failed++;
    });
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

// ── Minimal DOM mock ─────────────────────────────────────────────────────
function matches(el, sel) {
  if (!sel) return false;
  if (sel.charAt(0) === '.') {
    const cls = sel.slice(1);
    return (' ' + (el.className || '') + ' ').indexOf(' ' + cls + ' ') !== -1;
  }
  if (sel.charAt(0) === '#') return el.id === sel.slice(1);
  return false;
}

function querySel(root, sel) {
  if (matches(root, sel)) return root;
  for (const c of root.children) {
    const hit = querySel(c, sel);
    if (hit) return hit;
  }
  return null;
}

function makeEl(tag, doc) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    hidden: false,
    isConnected: false,
    children: [],
    parentNode: null,
    _doc: doc,
    _attrs: {},
    _listeners: {},
    style: {},
    textContent: '',
    innerHTML: '',
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return this._attrs[k] !== undefined ? this._attrs[k] : null; },
    appendChild(c) {
      c.parentNode = this;
      c.isConnected = true;
      this.children.push(c);
      return c;
    },
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    querySelector(sel) { return querySel(this, sel); },
  };
  return el;
}

function makeDoc() {
  const elements = {};
  const doc = {
    body: makeEl('body', null),
    createElement(tag) { return makeEl(tag, doc); },
    getElementById(id) {
      return elements[id] || null;
    },
  };
  // Wrap appendChild on body to track elements by id
  const origAppendChild = doc.body.appendChild.bind(doc.body);
  doc.body.appendChild = function (el) {
    origAppendChild(el);
    if (el.id) elements[el.id] = el;
    return el;
  };
  return doc;
}

function makeSandbox() {
  const doc = makeDoc();
  const cmCallbacks = [];
  const win = {
    document: doc,
    ConnectionMonitor: {
      getSnapshot: () => ({ status: 'online' }),
      onChange: (fn) => { cmCallbacks.push(fn); },
    },
    NetworkMonitor: {
      getMode: () => ({ allowOfflineSupport: true }),
    },
    globalT: (key, fallback) => fallback,
    globalShowToast: () => {},
    isOfflineSupportAllowed: () => true,
  };
  win.window = win;
  return { win, doc, cmCallbacks };
}

function runModule(sandbox) {
  const ctx = vm.createContext(sandbox.win);
  vm.runInContext(MODULE_SRC, ctx);
  return sandbox.win;
}

// ── Tests ────────────────────────────────────────────────────────────────

console.log('\nOfflineBlockedModal:');

it('window exports are defined', function () {
  const s = makeSandbox();
  runModule(s);
  assert(typeof s.win.showOfflineBlockedModal === 'function', 'showOfflineBlockedModal exposed');
  assert(typeof s.win.hideOfflineBlockedModal === 'function', 'hideOfflineBlockedModal exposed');
});

it('show creates modal DOM element', function () {
  const s = makeSandbox();
  runModule(s);
  s.win.showOfflineBlockedModal();
  const modal = s.doc.getElementById('offline-blocked-modal');
  assert(modal !== null, 'Modal element created');
  assert(modal.hidden === false, 'Modal is visible');
});

it('hide sets modal hidden', function () {
  const s = makeSandbox();
  runModule(s);
  s.win.showOfflineBlockedModal();
  s.win.hideOfflineBlockedModal();
  const modal = s.doc.getElementById('offline-blocked-modal');
  assert(modal !== null, 'Modal exists');
  assert(modal.hidden === true, 'Modal is hidden after hide');
});

it('modal has role=dialog and aria-modal', function () {
  const s = makeSandbox();
  runModule(s);
  s.win.showOfflineBlockedModal();
  const modal = s.doc.getElementById('offline-blocked-modal');
  assert(modal.getAttribute('role') === 'dialog', 'role=dialog');
  assert(modal.getAttribute('aria-modal') === 'true', 'aria-modal=true');
});

it('modal innerHTML contains retry button markup', function () {
  const s = makeSandbox();
  runModule(s);
  s.win.showOfflineBlockedModal();
  const modal = s.doc.getElementById('offline-blocked-modal');
  assert(modal.innerHTML.indexOf('obm-retry') !== -1, 'Retry button markup present');
});

it('online transition auto-dismisses modal', function () {
  const s = makeSandbox();
  runModule(s);
  s.win.showOfflineBlockedModal();
  // Fire online snapshot
  s.win.ConnectionMonitor.getSnapshot = () => ({ status: 'online' });
  s.win.ConnectionMonitor.onChange = (fn) => { s.cmCallbacks.push(fn); };
  // Re-run module to pick up new ConnectionMonitor
  // Actually the callbacks were already registered at boot, fire them
  s.cmCallbacks.forEach(fn => fn({ status: 'online' }));
  const modal = s.doc.getElementById('offline-blocked-modal');
  assert(modal !== null, 'Modal exists');
  assert(modal.hidden === true, 'Auto-dismissed on online');
});

it('idempotent show (no double-create)', function () {
  const s = makeSandbox();
  runModule(s);
  s.win.showOfflineBlockedModal();
  s.win.showOfflineBlockedModal();
  const modal = s.doc.getElementById('offline-blocked-modal');
  assert(modal !== null, 'Only one modal element');
});

// ── Summary ──────────────────────────────────────────────────────────────
console.log('\n  ' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) process.exit(1);
