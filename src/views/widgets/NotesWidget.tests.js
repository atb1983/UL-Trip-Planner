/**
 * NotesWidget.tests.js — My Notes widget tests.
 * =============================================
 *
 * Tests:
 *   1. Module structure & registration (window bridge + WidgetRegistry + exports)
 *   2. Persistence (TripDialedStorage adapter + legacy flat-key fallback)
 *   3. Mount rendering (header, add form, empty state)
 *   4. Add note → row appears + persisted
 *   5. Checkbox toggle → done state + persisted
 *   6. Remove note → row gone + persisted
 *   7. Reset → two-step inline confirm clears the list
 *   8. Unmount cleanup
 *   9. NotesFullWidget — template exposed, registry registered, dated rows render
 *
 * Run: node src/views/widgets/NotesWidget.tests.js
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

const WIDGET_DIR = path.join(__dirname);
const widgetSrc = fs.readFileSync(path.join(WIDGET_DIR, 'NotesWidget.mjs'), 'utf8');
const fullSrc = fs.readFileSync(path.join(WIDGET_DIR, 'NotesFullWidget.mjs'), 'utf8');

// ── Tiny DOM-lite mock ─────────────────────────────────────────────────────
// Elements cache per semantic selector so re-querying the same slot element
// (e.g. .nt-reset vs [data-nt-reset]) returns the same instance — this is
// what makes the two-step reset arm/disarm observable in tests.

function selectorKey(sel) {
  if (!sel) return sel;
  if (sel.indexOf('nt-reset') !== -1) return 'nt-reset';
  if (sel.indexOf('nt-input') !== -1) return 'nt-input';
  if (sel.indexOf('nt-add') !== -1) return 'nt-add';
  if (sel.indexOf('nt-list') !== -1) return 'nt-list';
  if (sel.indexOf('nt-emoji-chip') !== -1) return 'nt-emoji-chip';
  if (sel.indexOf('nt-head-count') !== -1) return 'nt-head-count';
  if (sel.indexOf('nt-count') !== -1) return 'nt-count';
  const m = sel.match(/data-nt-toggle="([^"]+)"/);
  if (m) return 'toggle-' + m[1];
  const d = sel.match(/data-nt-del="([^"]+)"/);
  if (d) return 'del-' + d[1];
  return sel;
}

function createMockElement(tag, attrsMap) {
  const listeners = {};
  const attrs = Object.assign({}, attrsMap || {});
  const children = [];
  const self = {
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    className: '',
    value: '',
    _innerHTML: '',
    parentNode: null,
    _els: {},
    classList: {
      add() {}, remove() {}, contains() { return false; }, toggle() {}
    },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v); },
    get textContent() { return this._textContent !== undefined ? this._textContent : this._innerHTML.replace(/<[^>]+>/g, ''); },
    set textContent(v) { this._textContent = String(v); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return attrs[k] !== undefined ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    trigger(type, ev) {
      if (listeners[type]) listeners[type].forEach(fn => fn(ev || {}));
    },
    appendChild(child) { children.push(child); return child; },
    focus() {},
    querySelector(sel) {
      const key = selectorKey(sel);
      if (!this._els[key]) this._els[key] = elementFor(sel);
      return this._els[key];
    },
    querySelectorAll(sel) {
      const key = selectorKey(sel);
      if (!this._els[key]) this._els[key] = elementFor(sel);
      return [this._els[key]];
    }
  };
  return self;

  function elementFor(sel) {
    if (sel.indexOf('data-nt-toggle=') !== -1) {
      const m = sel.match(/data-nt-toggle="([^"]+)"/);
      return createMockElement('input', { 'data-nt-toggle': m[1] });
    }
    if (sel.indexOf('data-nt-del=') !== -1) {
      const m = sel.match(/data-nt-del="([^"]+)"/);
      return createMockElement('button', { 'data-nt-del': m[1] });
    }
    const base = {};
    if (sel.indexOf('nt-emoji-chip') !== -1) base['data-nt-emoji'] = '📌';
    if (sel.indexOf('[data-nt-add]') !== -1) base['data-nt-add'] = '1';
    if (sel.indexOf('[data-nt-reset]') !== -1) base['data-nt-reset'] = '1';
    if (sel.indexOf('[data-nt-toggle]') !== -1) base['data-nt-toggle'] = 'n1';
    if (sel.indexOf('.nt-reset') !== -1) base['data-nt-reset'] = '1';
    if (sel.indexOf('.nt-check') !== -1) base['data-nt-toggle'] = 'n1';
    if (sel.indexOf('#nt-input') !== -1) base.id = 'nt-input';
    return createMockElement('div', base);
  }
}

function runSandbox(customGlobals = {}, storageOverride) {
  const registered = {};
  // storageOverride === false → no TripDialedStorage at all, so the widget
  // exercises the legacy flat-key localStorage fallback path.
  const storage = storageOverride === false ? null : (storageOverride || { get: () => [], set: () => {}, has: () => false, remove: () => {} });
  const mockBaseWidget = {
    header: (emoji, title, meta, opts) => {
      opts = opts || {};
      return `<div class="w-h"><span class="w-emoji">${emoji}</span><span class="w-title" id="${opts.titleId || ''}">${title}</span>${meta || ''}</div>`;
    },
    container: (body, extraClass, opts) => {
      opts = opts || {};
      return `<div class="widget ${extraClass || ''}" role="region" aria-labelledby="${opts.labelledBy || ''}">${body}</div>`;
    }
  };

  const sandbox = {
    console: console,
    setTimeout: () => 0,
    window: {
      BaseWidget: mockBaseWidget,
      WidgetRegistry: {
        register: (name, desc) => { registered[name] = desc; }
      },
      ...customGlobals
    },
    document: {
      createElement: (tag) => createMockElement(tag)
    }
  };
  if (storage) sandbox.window.TripDialedStorage = storage;
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripEsm(widgetSrc), ctx);
  return { sandbox: sandbox.window, ctx, registered };
}

function runFullSandbox() {
  const registered = {};
  const storage = { get: () => [], set: () => {}, has: () => false, remove: () => {} };
  const sandbox = {
    console: console,
    setTimeout: () => 0,
    window: {
      TripDialedStorage: storage,
      WidgetRegistry: {
        register: (name, desc) => { registered[name] = desc; }
      }
    },
    document: {
      createElement: (tag) => createMockElement(tag)
    }
  };
  sandbox.window.window = sandbox.window;
  sandbox.window.document = sandbox.document;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(stripEsm(fullSrc), ctx);
  return { sandbox: sandbox.window, ctx, registered };
}

const tester = new SimpleTester();

(async function () {
  await tester.group('1. Module Structure & Registration', (t) => {
    const { sandbox, ctx, registered } = runSandbox();
    t.assert(typeof sandbox.mountNotesWidget === 'function', 'mountNotesWidget exported on window');
    t.assert(typeof sandbox.unmountNotesWidget === 'function', 'unmountNotesWidget exported on window');
    t.assert(typeof sandbox.refreshNotesWidget === 'function', 'refreshNotesWidget exported on window');
    t.assert(typeof ctx._readNotes === 'function', '_readNotes exported for tests');
    t.assert(typeof ctx._writeNotes === 'function', '_writeNotes exported for tests');
    t.assert(registered.Notes != null, 'Registered in WidgetRegistry as Notes');
    t.assert(typeof registered.Notes.mount === 'function', 'WidgetRegistry entry has mount');
  });

  await tester.group('2. Persistence — TripDialedStorage adapter', (t) => {
    const store = { 'td_notes': null };
    const storage = {
      get: (k, fb) => (store[k] !== null && store[k] !== undefined) ? store[k] : fb,
      set: (k, v) => { store[k] = v; },
      has: (k) => store[k] !== null && store[k] !== undefined,
      remove: (k) => { store[k] = null; }
    };
    const { ctx } = runSandbox({}, storage);

    ctx._writeNotes([{ id: 'n1', emoji: '📌', text: 'Call ranger', done: false, createdAt: '2026-08-21T10:00:00Z' }]);
    t.assert(Array.isArray(store['td_notes']), 'set() persisted the notes array through TripDialedStorage');
    t.assert(store['td_notes'].length === 1 && store['td_notes'][0].text === 'Call ranger', 'stored note keeps its text');

    const read = ctx._readNotes();
    t.assert(read.length === 1 && read[0].id === 'n1', 'get() returns the stored notes');

    ctx._writeNotes([]);
    t.assert(store['td_notes'].length === 0, 'empty write persists an empty list');
  });

  await tester.group('3. Persistence — legacy flat-key fallback', (t) => {
    const flat = {};
    const windowWithLS = {
      localStorage: {
        getItem: (k) => (k in flat ? flat[k] : null),
        setItem: (k, v) => { flat[k] = String(v); },
        removeItem: (k) => { delete flat[k]; }
      }
    };
    flat['td_notes'] = JSON.stringify([{ id: 'n1', emoji: '✅', text: 'Pack water', done: false, createdAt: '2026-08-21T10:00:00Z' }]);
    const { ctx } = runSandbox(windowWithLS, false);
    const read = ctx._readNotes();
    t.assert(read.length === 1 && read[0].text === 'Pack water', 'falls back to the flat td_notes key when the adapter is absent');
    ctx._writeNotes([{ id: 'n2', emoji: '📌', text: 'Second note', done: false, createdAt: '2026-08-21T11:00:00Z' }]);
    const parsed = JSON.parse(flat['td_notes']);
    t.assert(parsed.length === 1 && parsed[0].text === 'Second note', 'write falls back to localStorage when the adapter is absent');
  });

  await tester.group('4. Mount Rendering', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);

    t.assert(slot.innerHTML.includes('nt-widget'), 'Rendered with nt-widget class');
    t.assert(slot.innerHTML.includes('aria-labelledby="notes-widget-title"'), 'Complies with BaseWidget ARIA labelledBy');
    t.assert(slot.innerHTML.includes('My Notes'), 'Rendered title in header');
    t.assert(slot.innerHTML.includes('nt-mini-preview'), 'Included collapsed mini-preview');
    t.assert(slot.innerHTML.includes('nt-empty'), 'Shows the empty state with no notes');
    t.assert(slot.innerHTML.includes('data-nt-add'), 'Rendered the Add button');
    t.assert(slot.innerHTML.includes('data-nt-reset'), 'Rendered the Reset button');
    t.assert(slot.innerHTML.includes('data-nt-emoji'), 'Rendered the emoji chips');
  });

  await tester.group('5. Add Note Interaction', (t) => {
    const store = { 'td_notes': [] };
    const storage = {
      get: (k, fb) => (store[k] !== undefined ? store[k] : fb),
      set: (k, v) => { store[k] = v; },
      has: (k) => store[k] !== undefined && store[k].length > 0,
      remove: (k) => { store[k] = []; }
    };
    const { sandbox } = runSandbox({}, storage);
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);

    const input = slot.querySelector('#nt-input');
    input.value = 'Refill water at the spring';
    const addBtn = slot.querySelector('[data-nt-add]');
    addBtn.trigger('click');

    t.assert(store['td_notes'].length === 1, 'clicking Add persists one note');
    t.assert(store['td_notes'][0].text === 'Refill water at the spring', 'note text matches the input');
    t.assert(store['td_notes'][0].emoji === '📌', 'default emoji is the first chip');
    t.assert(!!store['td_notes'][0].createdAt, 'note carries a createdAt timestamp for the full panel');

    // Second mount (simulating a re-render) renders the stored row.
    sandbox.mountNotesWidget(slot);
    t.assert(slot.innerHTML.includes('Refill water at the spring'), 'stored note renders after re-mount');
    t.assert(slot.innerHTML.includes('nt-row'), 'renders note rows when the list is non-empty');
  });

  await tester.group('6. Checkbox Toggle (strike-through state)', (t) => {
    const notes = [{ id: 'n1', emoji: '📌', text: 'Book campsite', done: false, createdAt: '2026-08-21T10:00:00Z' }];
    const store = { 'td_notes': notes };
    const storage = {
      get: (k, fb) => (store[k] !== undefined ? store[k] : fb),
      set: (k, v) => { store[k] = v; },
      has: (k) => true,
      remove: (k) => { store[k] = []; }
    };
    const { sandbox } = runSandbox({}, storage);
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);

    const listEl = slot.querySelector('.nt-list');
    const toggleEl = createMockElement('input', { 'data-nt-toggle': 'n1' });
    listEl.trigger('click', { target: toggleEl });

    t.assert(store['td_notes'][0].done === true, 'checkbox click flips the note to done');
    t.assert(slot.innerHTML.includes('done'), 're-render applies the strike-through done class');
  });

  await tester.group('7. Remove Note Interaction', (t) => {
    const notes = [{ id: 'n1', emoji: '📌', text: 'Buy map', done: false, createdAt: '2026-08-21T10:00:00Z' },
                   { id: 'n2', emoji: '✅', text: 'Charge GPS', done: true, createdAt: '2026-08-21T11:00:00Z' }];
    const store = { 'td_notes': notes };
    const storage = {
      get: (k, fb) => (store[k] !== undefined ? store[k] : fb),
      set: (k, v) => { store[k] = v; },
      has: (k) => true,
      remove: (k) => { store[k] = []; }
    };
    const { sandbox } = runSandbox({}, storage);
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);

    const listEl = slot.querySelector('.nt-list');
    const delEl = createMockElement('button', { 'data-nt-del': 'n1' });
    listEl.trigger('click', { target: delEl });

    t.assert(store['td_notes'].length === 1 && store['td_notes'][0].id === 'n2', 'removing a note keeps the others');
    t.assert(!slot.innerHTML.includes('Buy map'), 're-render no longer shows the removed note');
  });

  await tester.group('8. Reset — two-step inline confirm', (t) => {
    const notes = [{ id: 'n1', emoji: '📌', text: 'One note', done: false, createdAt: '2026-08-21T10:00:00Z' }];
    const store = { 'td_notes': notes };
    const storage = {
      get: (k, fb) => (store[k] !== undefined ? store[k] : fb),
      set: (k, v) => { store[k] = v; },
      has: (k) => true,
      remove: (k) => { store[k] = []; }
    };
    const { sandbox } = runSandbox({}, storage);
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);

    const resetBtn = slot.querySelector('[data-nt-reset]');
    resetBtn.trigger('click');
    t.assert(resetBtn.getAttribute('data-nt-reset-armed') === '1', 'first click arms the inline confirm (no dialog helper)');
    t.assert(store['td_notes'].length === 1, 'list is unchanged after the first click');

    resetBtn.trigger('click');
    t.assert(store['td_notes'].length === 0, 'second click clears the list');
  });

  await tester.group('9. Reset — shared confirm dialog when available', (t) => {
    const notes = [{ id: 'n1', emoji: '📌', text: 'One note', done: false, createdAt: '2026-08-21T10:00:00Z' }];
    const store = { 'td_notes': notes };
    const storage = {
      get: (k, fb) => (store[k] !== undefined ? store[k] : fb),
      set: (k, v) => { store[k] = v; },
      has: (k) => true,
      remove: (k) => { store[k] = []; }
    };
    let confirmOpts = null;
    const { sandbox } = runSandbox({
      globalShowConfirmDialogV2: (opts) => { confirmOpts = opts; }
    }, storage);
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);

    const resetBtn = slot.querySelector('[data-nt-reset]');
    resetBtn.trigger('click');

    t.assert(confirmOpts !== null, 'reset routes through globalShowConfirmDialogV2 when present');
    t.assert(confirmOpts.type === 'danger', 'confirm dialog uses the danger tone');
    t.assert(typeof confirmOpts.onConfirm === 'function', 'confirm dialog carries an onConfirm callback');

    confirmOpts.onConfirm();
    t.assert(store['td_notes'].length === 0, 'confirming the dialog clears the list');
  });

  await tester.group('10. Unmount Cleanup', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);
    t.assert(slot.innerHTML.length > 0, 'Slot populated on mount');

    sandbox.unmountNotesWidget(slot);
    t.assert(slot.innerHTML === '', 'Slot innerHTML cleared on unmount');
  });

  await tester.group('11. NotesFullWidget — inspector panel', (t) => {
    const { sandbox, registered } = runFullSandbox();
    t.assert(typeof sandbox.NotesFullTemplate === 'string' && sandbox.NotesFullTemplate.includes('at-insp-notes'), 'NotesFullTemplate exposed on window');
    t.assert(typeof sandbox.mountNotesFull === 'function', 'mountNotesFull exposed on window');
    t.assert(typeof sandbox.unmountNotesFull === 'function', 'unmountNotesFull exposed on window');
    t.assert(registered.NotesFull != null, 'Registered in WidgetRegistry as NotesFull');

    const slot = createMockElement('div');
    const notes = [
      { id: 'n1', emoji: '📌', text: 'Call ranger station', done: false, createdAt: '2026-08-21T10:00:00Z' },
      { id: 'n2', emoji: '✅', text: 'Pack map', done: true, createdAt: '2026-08-20T09:00:00Z' }
    ];
    sandbox.mountNotesFull(slot, { notes: notes });
    t.assert(slot.innerHTML.includes('at-insp-panel'), 'mounts the shared inspector panel chrome');
    const bodyEl = slot.querySelector('#at-insp-notes-body');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('Call ranger station'), 'renders the first note');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('Pack map'), 'renders the second note');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('nt-when'), 'renders a date row per note');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('data-nt-reset'), 'full panel exposes the reset action');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
