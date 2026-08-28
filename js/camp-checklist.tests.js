/**
 * js/camp-checklist.tests.js — unit tests for the end-of-day camp setup
 * checklist engine (PR-TF.10).
 *
 * Covers:
 *   1. defaultTasks — stable keys + icons + EN/ES labels.
 *   2. read — merges stored state over defaults; malformed/missing → all false.
 *   3. toggle — flips + persists; unknown key is a no-op.
 *   4. reset — clears the stored map (all unchecked again).
 *   5. progress — done/total/pct.
 *   6. render — builds a card with role=checkbox rows + delegated toggle
 *      (document stub); persisted toggles round-trip.
 *   7. Window exposure contract (GAS include-pipeline safe).
 *
 * Loading mirrors the other js/*.mjs tests: the module is a plain IIFE that
 * attaches window.CampChecklist, so it loads through a vm sandbox.
 *
 * Run: node js/camp-checklist.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function makeStore(initial) {
  const store = Object.assign({}, initial || {});
  return {
    store,
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
}

// Minimal element stub with enough DOM surface for render() to build a card.
function makeEl(tag) {
  const el = {
    tagName: (tag || 'div').toUpperCase(),
    children: [],
    _cls: new Set(),
    attrs: {},
    style: {},
    parentNode: null,
    innerHTML: '',
    get classList() {
      return {
        add: (c) => el._cls.add(c),
        remove: (c) => el._cls.delete(c),
        toggle: (c, force) => {
          const on = force === undefined ? !el._cls.has(c) : !!force;
          if (on) el._cls.add(c); else el._cls.delete(c);
          return on;
        },
        contains: (c) => el._cls.has(c),
      };
    },
    setAttribute: (k, v) => { el.attrs[k] = String(v); },
    getAttribute: (k) => (k in el.attrs ? el.attrs[k] : null),
    removeAttribute: (k) => { delete el.attrs[k]; },
    appendChild: (child) => { child.parentNode = el; el.children.push(child); return child; },
    removeChild: (child) => { el.children = el.children.filter((c) => c !== child); },
    addEventListener() {},
    removeEventListener() {},
    querySelector(sel) {
      if (sel === '.cc-progress') return el._progress;
      if (sel === '.cc-fill') return el._fill;
      if (sel === '.cc-row') return el.children[0] || null;
      if (sel === '.cc-root') return el.children.find((c) => c.className === 'cc-root') || null;
      return null;
    },
    querySelectorAll(sel) { return sel === '.cc-row' ? (el._rows || []) : []; },
  };
  return el;
}

function loadCampChecklist(storage) {
  const src = fs.readFileSync(path.join(__dirname, 'camp-checklist.mjs'), 'utf8');
  const win = { CampChecklist: undefined, localStorage: storage || makeStore() };
  const sb = {
    console,
    window: win,
    localStorage: win.localStorage,
    document: { createElement: (tag) => makeEl(tag), body: makeEl('body') },
    module: { exports: {} },
  };
  vm.createContext(sb);
  vm.runInContext(src, sb);
  return win.CampChecklist;
}

let passed = 0, failed = 0;
function group(name, fn) {
  console.log('\n' + name);
  fn((cond, msg) => { if (cond) passed++; else { failed++; console.log('  ✗ ' + msg); } });
}
function assert(t, cond, msg) { t(cond, msg); }

const store = makeStore();
const CC = loadCampChecklist(store);

// ── defaultTasks ──────────────────────────────────────────────────
group('defaultTasks: stable keys + labels', (t) => {
  const tasks = CC.defaultTasks();
  assert(t, Array.isArray(tasks) && tasks.length >= 6, 'returns a default task list');
  assert(t, tasks.every((x) => x.key && x.icon && x.label && x.labelEs), 'every task has key, icon, EN + ES label');
  assert(t, tasks[0].key === 'pitch', 'first task is pitching the tent');
});

// ── read ──────────────────────────────────────────────────────────
group('read: merges stored state over defaults', (t) => {
  const empty = CC.read();
  assert(t, Object.keys(empty).length === CC.defaultTasks().length, 'read returns all default keys');
  assert(t, Object.values(empty).every((v) => v === false), 'fresh state is all unchecked');

  // Seed a stored map and re-load a fresh module instance sharing the store.
  store.setItem('td_camp_checklist', JSON.stringify({ pitch: true, water: true }));
  const CC2 = loadCampChecklist(store);
  const merged = CC2.read();
  assert(t, merged.pitch === true && merged.water === true, 'stored true values restored');
  assert(t, merged.sleep === false, 'unset keys default to false');
  // Malformed stored value → treated as absent (all false).
  store.setItem('td_camp_checklist', '{not json');
  const CC3 = loadCampChecklist(store);
  assert(t, Object.values(CC3.read()).every((v) => v === false), 'malformed storage falls back to all-unchecked');
  delete store.store['td_camp_checklist'];
});

// ── toggle ────────────────────────────────────────────────────────
group('toggle: flips + persists; unknown key is a no-op', (t) => {
  const r1 = CC.toggle('pitch');
  assert(t, r1.state.pitch === true, 'toggle turns pitch on');
  assert(t, r1.progress.done === 1, 'progress reflects one done');
  const r2 = CC.toggle('pitch');
  assert(t, r2.state.pitch === false, 'toggle again turns pitch off');
  const before = JSON.parse(store.store['td_camp_checklist']);
  const r3 = CC.toggle('does-not-exist');
  assert(t, r3.state['does-not-exist'] === undefined, 'unknown key is a no-op');
  assert(t, JSON.stringify(before) === JSON.stringify(JSON.parse(store.store['td_camp_checklist'])),
    'unknown key does not rewrite storage');
});

// ── progress ──────────────────────────────────────────────────────
group('progress: done/total/pct', (t) => {
  const all = CC.defaultTasks();
  const state = {};
  all.forEach((x) => { state[x.key] = false; });
  state[all[0].key] = true; state[all[1].key] = true;
  const p = CC.progress(state);
  assert(t, p.done === 2 && p.total === all.length, 'done/total correct');
  assert(t, p.pct === Math.round((2 / all.length) * 100), 'pct rounds correctly');
});

// ── reset ─────────────────────────────────────────────────────────
group('reset: clears stored map', (t) => {
  CC.toggle('cook');
  CC.reset();
  assert(t, Object.values(CC.read()).every((v) => v === false), 'reset returns all unchecked');
});

// ── render ────────────────────────────────────────────────────────
group('render: builds a card with toggle rows (document stub)', (t) => {
  const slot = makeEl('div');
  const card = CC.render(slot);
  assert(t, card && card.className === 'cc-root', 'render appends a .cc-root card to the slot');
  assert(t, slot.children.length === 1, 'slot receives exactly the card');
  assert(t, card.innerHTML.indexOf('cc-row') !== -1, 'card markup includes task rows');
  assert(t, card.innerHTML.indexOf('data-cc-key="pitch"') !== -1, 'rows carry stable keys');
  assert(t, card.innerHTML.indexOf('role="checkbox"') !== -1, 'rows are ARIA checkboxes');
  CC.unmount(slot);
  assert(t, slot.children.length === 0, 'unmount removes the card');
});

// ── Exposure contract ─────────────────────────────────────────────
group('exposure contract: window attach + GAS-include safe', (t) => {
  assert(t, typeof CC.read === 'function', 'read exported');
  assert(t, typeof CC.toggle === 'function', 'toggle exported');
  assert(t, typeof CC.render === 'function', 'render exported');
  const src = fs.readFileSync(path.join(__dirname, 'camp-checklist.mjs'), 'utf8');
  assert(t, /window\.CampChecklist\s*=/.test(src), 'attaches window.CampChecklist');
  assert(t, !/^\s*import\s+/m.test(src), 'no ESM import statements (GAS include-pipeline safe)');
  assert(t, !/^\s*export\s+(default|function|const|let|var|class)/m.test(src),
    'no ESM export statements (GAS include-pipeline safe)');
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed === 0 ? 0 : 1);