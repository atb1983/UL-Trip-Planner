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
    // Mirrors the real BaseWidget.header: metaHtml/actionsHtml take precedence
    // over the plain meta param, exactly like the production helper.
    header: (emoji, title, meta, opts) => {
      opts = opts || {};
      let html = `<div class="w-h"><span class="w-emoji">${emoji}</span><span class="w-title" id="${opts.titleId || ''}">${title}</span>`;
      if (opts.metaHtml) html += opts.metaHtml;
      else if (meta != null && meta !== '') html += `<span class="w-meta">${meta}</span>`;
      if (opts.actionsHtml) html += `<span class="widget-actions">${opts.actionsHtml}</span>`;
      html += '</div>';
      return html;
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
    // On a short screen the capped note list used to SQUASH its rows
    // (flex-shrink default 1), so the two-line text + meta line overflowed the
    // row border into the next card (user report). Rows must keep their natural
    // height and let the list scroll.
    t.assert(/\.nt-row\{[^}]*flex:0 0 auto/.test(slot.innerHTML),
      'note rows never shrink below their content — the capped list scrolls instead');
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

  await tester.group('5b. Emoji picker — popover toggle + selection feeds the note', (t) => {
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

    const btn = slot.querySelector('.nt-emoji-btn');
    const pop = slot.querySelector('.nt-emoji-pop');
    t.assert(slot.innerHTML.indexOf('aria-expanded="false"') !== -1, 'emoji button starts collapsed in markup');
    t.assert(slot.innerHTML.indexOf('aria-haspopup="listbox"') !== -1, 'emoji button declares the listbox popup role');
    t.assert(!!pop && slot.innerHTML.indexOf('role="listbox"') !== -1, 'popover carries the listbox role');

    btn.trigger('click');
    t.assert(btn.getAttribute('aria-expanded') === 'true', 'clicking the emoji button opens the popover');
    t.assert(typeof slot._ntCloseEmojiPop === 'function', 'popover closer stored on the slot for cleanup');

    // Pick a different emoji from the popover.
    const opt = createMockElement('button', { 'data-nt-emoji': '✅' });
    pop.trigger('click', { target: opt });
    t.assert(btn.textContent === '✅', 'selecting an emoji updates the button label');
    t.assert(btn.getAttribute('aria-expanded') === 'false', 'selecting an emoji closes the popover');

    // The selected emoji feeds the next note.
    const input = slot.querySelector('#nt-input');
    input.value = 'Charged battery';
    const addBtn = slot.querySelector('[data-nt-add]');
    addBtn.trigger('click');
    t.assert(store['td_notes'].length === 1 && store['td_notes'][0].emoji === '✅',
      'the popover-selected emoji is applied to the added note');

    sandbox.unmountNotesWidget(slot);
    t.assert(slot._ntCloseEmojiPop === null, 'unmount clears the popover closer');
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

  await tester.group('6b. Progress bar = completed share (not inverted — user request)', (t) => {
    function progressSandbox(doneFlags) {
      const notes = doneFlags.map((done, i) => ({
        id: 'n' + i, emoji: '📌', text: 'Note ' + i, done: done, createdAt: '2026-08-21T10:00:00Z'
      }));
      const store = { 'td_notes': notes };
      const storage = {
        get: (k, fb) => (store[k] !== undefined ? store[k] : fb),
        set: (k, v) => { store[k] = v; },
        has: (k) => store[k] !== undefined && store[k].length > 0,
        remove: (k) => { store[k] = []; }
      };
      const { sandbox } = runSandbox({}, storage);
      const slot = createMockElement('div');
      sandbox.mountNotesWidget(slot);
      return slot;
    }

    const none = progressSandbox([false, false, false]);
    t.assert(none.querySelector('#nt-progress').style.width === '0%',
      '0 of 3 done → 0% (nothing completed yet)');

    const partial = progressSandbox([true, false, false]);
    t.assert(partial.querySelector('#nt-progress').style.width === '33%' &&
      partial.querySelector('#nt-progress-text').textContent === '33%',
      '1 of 3 done → 33% completed');

    const done = progressSandbox([true, true, true]);
    t.assert(done.querySelector('#nt-progress').style.width === '100%' &&
      done.querySelector('#nt-progress-text').textContent === '100%',
      'all done → 100% (checking everything off completes the bar — not inverted)');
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

  await tester.group('12. v2 reskin — header badge, meta rows, mini stat, collapse tool', (t) => {
    const { sandbox } = runSandbox();
    const notes = [
      { id: 'n1', emoji: '📌', text: 'Call ranger', done: false, createdAt: '2026-08-21T10:00:00Z', priority: 'high' },
      { id: 'n2', emoji: '✅', text: 'Pack map', done: true, createdAt: '2026-08-20T09:00:00Z', priority: 'low' },
      { id: 'n3', emoji: '🔥', text: 'Bear canister', done: false, createdAt: '2026-08-19T14:30:00Z', priority: 'medium' }
    ];
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot, { notes: notes });

    // Header badge — "N · M open" (mock BaseWidget renders the meta param).
    t.assert(slot.innerHTML.includes('nt-head-count'), 'header badge element present');
    // Two-line rows — text over a meta line with date + priority badge.
    t.assert(slot.innerHTML.includes('nt-content'), 'row content wrapper (two-line layout) present');
    t.assert(slot.innerHTML.includes('nt-meta'), 'row meta line present');
    t.assert(slot.innerHTML.includes('nt-when'), 'row date present');
    t.assert(slot.innerHTML.includes('nt-priority-badge'), 'row priority badge present');
    // Delete button revealed on hover only (opacity handled by CSS).
    t.assert(slot.innerHTML.includes('nt-del'), 'delete button present');
    // Mini stat — "N / M open" with spaces.
    t.assert(slot.innerHTML.includes('2 / 3'), 'mini preview stat reads open / total');
    // User request: the header collapse section tool is removed.
    t.assert(slot.innerHTML.indexOf('data-nt-sec-action="collapse"') === -1, 'collapse section tool removed');
  });

  await tester.group('12b. v2 reskin — header section tools removed (dashboard owns collapse)', (t) => {
    const { sandbox } = runSandbox({
      WidgetRegistry: {
        register: () => {},
        setWidgetState: () => {}
      }
    });
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);
    // User request: the .widget-actions / .nt-sec-tools collapse button was
    // removed from the widget header (the dashboard's section tools own
    // expand/collapse now) — no leftover chrome may render.
    t.assert(slot.innerHTML.indexOf('nt-sec-tools') === -1 && slot.innerHTML.indexOf('data-nt-sec-action') === -1,
      'no header section-tools chrome renders (nt-sec-tools / collapse action absent)');
    t.assert(slot.innerHTML.indexOf('nt-head-count') !== -1, 'the N · M open badge still renders in the header');
  });

  await tester.group('12b2. Header uses the canonical .widget .w-h chrome (standard height)', (t) => {
    // Regression (user request): the Notes header was visibly taller than
    // sibling widgets (Forecast, etc.) because of local CSS re-skinning the
    // shared .w-h header — a 32px emoji box, 14px title, 10px padding-bottom.
    // The header must be the canonical BaseWidget.header markup styled by the
    // shared .widget .w-h rules (same height as every other widget).
    t.assert(/BaseWidget\.header\(\s*'📝'|BaseWidget\.header\(\s*'<svg/.test(widgetSrc),
      'header is generated by the canonical BaseWidget.header');
    t.assert(widgetSrc.indexOf('.nt-widget .w-h{') === -1
      && widgetSrc.indexOf('.nt-widget .w-h .w-emoji') === -1
      && widgetSrc.indexOf('.nt-widget .w-h .w-title') === -1,
      'no local .nt-widget .w-h overrides (emoji box / title / padding) — the shared .widget .w-h chrome governs the header height');
  });

  await tester.group('12c. v2 reskin — empty state icon + title + desc', (t) => {
    const { sandbox } = runSandbox();
    const slot = createMockElement('div');
    sandbox.mountNotesWidget(slot);
    t.assert(slot.innerHTML.includes('nt-empty'), 'empty state present');
    t.assert(slot.innerHTML.includes('nt-empty-ic'), 'empty state icon present');
    t.assert(slot.innerHTML.includes('nt-empty-title'), 'empty state title present');
    t.assert(slot.innerHTML.includes('nt-empty-desc'), 'empty state description present');
  });

  await tester.group('12f. Add-row controls share one height in mini and full widgets', (t) => {
    const mini = runSandbox();
    const miniSlot = createMockElement('div');
    mini.sandbox.mountNotesWidget(miniSlot);
    t.assert(miniSlot.innerHTML.includes('.nt-add-row{display:flex;gap:6px;align-items:center;height:36px;flex-wrap:nowrap;}'),
      'mini add row has an explicit 36px height');
    t.assert(miniSlot.innerHTML.includes('.nt-add-row>*{height:36px;min-height:36px;box-sizing:border-box;}'),
      'mini add-row controls are forced to the same 36px height');
    t.assert(miniSlot.innerHTML.includes('.nt-add-row .nt-input{flex:1;min-width:0;width:auto;height:36px;min-height:36px;box-sizing:border-box;margin:0;padding:0 12px;'),
      'mini note input resets legacy spacing and uses compact aligned sizing');
    t.assert(miniSlot.innerHTML.includes('.nt-reset{flex-shrink:0;width:auto;max-width:100%;margin:0 0 0 auto;}'),
      'mini reset action is pushed to the right edge of the footer');
    t.assert(miniSlot.innerHTML.includes('.nt-add-row .nt-add-btn{flex-shrink:0;width:auto;max-width:100%;margin:0;}'),
      'mini Add action fits its content instead of stretching across the row');

    const full = runFullSandbox();
    const fullSlot = createMockElement('div');
    full.sandbox.mountNotesFull(fullSlot);
    t.assert(fullSlot.innerHTML.includes('.at-insp-notes .nt-add-row{display:flex;gap:6px;align-items:center;height:36px}'),
      'full add row has an explicit 36px height');
    t.assert(fullSlot.innerHTML.includes('.at-insp-notes .nt-add-row>*{height:36px;min-height:36px;box-sizing:border-box}'),
      'full add-row controls are forced to the same 36px height');
  });

  await tester.group('12g. Long notes wrap to multiple lines — widget never grows with text (user request 2026-08)', (t) => {
    const mini = runSandbox();
    const miniSlot = createMockElement('div');
    mini.sandbox.mountNotesWidget(miniSlot);
    const css = miniSlot.innerHTML;
    // The note text must wrap (multiline) — no nowrap + ellipsis single-line
    // clamp, which let long notes inflate the widget's min-content width.
    t.assert(!css.includes('.nt-text{display:block;font-size:12.5px;font-weight:600;line-height:1.35;color:var(--text-primary,#f8fafc);word-break:break-word;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'),
      'old single-line nowrap + ellipsis .nt-text clamp is gone');
    t.assert(css.includes('.nt-text{display:block;font-size:12.5px;font-weight:600;line-height:1.35;color:var(--text-primary,#f8fafc);word-break:break-word;overflow-wrap:anywhere;'),
      '.nt-text wraps multiline with overflow-wrap:anywhere');
    // The list stays height-capped + scrollable so the card never grows
    // vertically with the note count either.
    t.assert(css.includes('.nt-list{display:flex;flex-direction:column;gap:4px;margin-top:6px;max-height:230px;overflow-y:auto;'),
      'nt-list keeps its max-height + scroll (no vertical growth)');
  });

  await tester.group('12d. NotesFullWidget — filter chips + search', (t) => {
    const { sandbox } = runFullSandbox();
    const slot = createMockElement('div');
    const notes = [
      { id: 'n1', emoji: '📌', text: 'Refill water', done: false, createdAt: '2026-08-21T10:00:00Z', priority: 'high' },
      { id: 'n2', emoji: '✅', text: 'Pack map', done: true, createdAt: '2026-08-20T09:00:00Z', priority: 'low' },
      { id: 'n3', emoji: '🔥', text: 'Bear canister', done: false, createdAt: '2026-08-19T14:30:00Z', priority: 'high' }
    ];
    sandbox.mountNotesFull(slot, { notes: notes });
    const bodyEl = slot.querySelector('#at-insp-notes-body');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('data-nt-filter="all"'), 'All filter chip present');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('data-nt-filter="open"'), 'Open filter chip present');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('data-nt-filter="done"'), 'Done filter chip present');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('data-nt-filter="high"'), 'High filter chip present');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('at-insp-notes-search'), 'search input present');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('Refill water'), 'renders all notes initially');
    t.assert(!!bodyEl && bodyEl.innerHTML.includes('Pack map'), 'renders the done note too');
  });

  await tester.group('12e. NotesFullWidget — filter chip click + search narrow the list', (t) => {
    const { sandbox } = runFullSandbox();
    const slot = createMockElement('div');
    const notes = [
      { id: 'n1', emoji: '📌', text: 'Refill water', done: false, createdAt: '2026-08-21T10:00:00Z', priority: 'high' },
      { id: 'n2', emoji: '✅', text: 'Pack map', done: true, createdAt: '2026-08-20T09:00:00Z', priority: 'low' },
      { id: 'n3', emoji: '🔥', text: 'Bear canister', done: false, createdAt: '2026-08-19T14:30:00Z', priority: 'high' }
    ];
    sandbox.mountNotesFull(slot, { notes: notes });

    // Open filter → done note disappears.
    const filterBar = slot.querySelector('#at-insp-notes-filter-bar');
    const openChip = createMockElement('button', { 'data-nt-filter': 'open' });
    filterBar.trigger('click', { target: openChip });
    const listEl = slot.querySelector('#at-insp-notes-list');
    t.assert(!!listEl && listEl.innerHTML.includes('Refill water'), 'open filter keeps the open note');
    t.assert(!!listEl && listEl.innerHTML.includes('Bear canister'), 'open filter keeps the other open note');
    t.assert(!!listEl && !listEl.innerHTML.includes('Pack map'), 'open filter hides the done note');

    // Search narrows further (search 'water' → only the water note).
    const searchEl = slot.querySelector('#at-insp-notes-search');
    searchEl.value = 'water';
    searchEl.trigger('input');
    t.assert(!!listEl && listEl.innerHTML.includes('Refill water'), 'search keeps the matching note');
    t.assert(!!listEl && !listEl.innerHTML.includes('Bear canister'), 'search hides non-matching note');

    // Footer count — "N open · M total · saved with account".
    const countEl = slot.querySelector('.nt-count');
    t.assert(!!countEl && countEl.textContent.includes('2 open · 3 total'), 'footer count reflects open/total');
  });

  const success = tester.report();
  process.exit(success ? 0 : 1);
})();
