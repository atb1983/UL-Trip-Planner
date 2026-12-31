/**
 * DialogSavedLocation.bulk-delete.tests.js — the legacy favourites modal's
 * failed-bulk-delete restore.
 *
 * WHY THIS EXISTS. `_doBulkDelete` is optimistic: it prunes the selection from
 * `state.items` and persists that loss to storage BEFORE the requests go out.
 * Its own comment promised "Failed deletes are re-inserted at the top of the
 * list with a toast" — and the code only toasted. A failed delete therefore
 * looked complete locally and permanently (storage had already dropped the
 * row); the row came back only when some later fetch happened to re-read the
 * server, which is the exact class of defect this sweep exists to close.
 *
 * The suite executes the real method body (extracted and built as an object
 * literal) against a rejecting `api.rpc` and asserts the full contract:
 *   - the rows are restored, in their original order, before the untouched
 *     remainder;
 *   - storage is re-saved with the restored list, not the pruned one;
 *   - the toast says what happened;
 *   - mutation proof: with the restore block removed, the rows stay gone and
 *     the assertion above fails.
 *
 * Run: node src/views/DialogSavedLocation.bulk-delete.tests.js
 */

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const RAW = fs.readFileSync(path.join(ROOT, 'src', 'views', 'DialogSavedLocation.html'), 'utf8');

/** Source with comments blanked, so assertions see code, not prose about code. */
function code(src) {
  let out = '';
  for (let i = 0; i < src.length; i += 1) {
    const two = src.slice(i, i + 2);
    if (two === '/*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 1; out += ' '; continue; }
    if (two === '//' && src[i - 1] !== ':' && src[i - 1] !== '"' && src[i - 1] !== "'") {
      const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; out += ' '; continue;
    }
    out += src[i];
  }
  return out;
}
const SRC = code(RAW);

/** The balanced `_doBulkDelete(names) {…}` method, as source text. */
function methodSource() {
  const at = SRC.indexOf('_doBulkDelete(names) {');
  assert.notEqual(at, -1, '_doBulkDelete method found');
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') {
      depth -= 1;
      if (depth === 0) return SRC.slice(at, i + 1);
    }
  }
  throw new Error('unbalanced _doBulkDelete');
}

function loadMethod(options) {
  const opts = options || {};
  let source = methodSource();
  if (opts.removeRestore) {
    const before = source;
    source = source.replace(/\n\s*const failedSet[\s\S]*?\n\s*\}\n/, '\n');
    assert.notEqual(source, before, 'mutation: the restore block was removable');
  }
  const sandbox = { Set, Date, console, window: { globalT: null } };
  vm.createContext(sandbox);
  vm.runInContext('var api = ({ ' + source + ' });', sandbox, { filename: 'DialogSavedLocation.extracted.js' });
  return sandbox.api._doBulkDelete;
}

function makeThis(rpc) {
  const state = { items: [{ name: 'A' }, { name: 'B' }, { name: 'C' }], selectedItems: new Set(['A', 'B']) };
  const saved = [];
  const toasts = [];
  return {
    state,
    saved,
    toasts,
    self: {
      state,
      _saveToStorage: (items) => { saved.push(items.map((p) => p.name)); },
      globalResetRenderedCount() {},
      globalRender() {},
      globalShowToast: (msg) => { toasts.push(String(msg)); },
      api: { rpc },
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a failed bulk delete restores the rows it pruned, in order, and re-saves', async () => {
  const run = makeThis(() => Promise.reject(new Error('offline')));
  loadMethod().call(run.self, ['A', 'B']);
  await flush();
  assert.equal(run.state.items.map((p) => p.name).join(','), 'A,B,C',
    'both failed rows are back at the top, before the untouched remainder');
  assert.equal((run.saved[run.saved.length - 1] || []).join(','), 'A,B,C',
    'the restored list is persisted — storage must not keep the optimistic loss');
  assert.ok(run.toasts.some((m) => m.indexOf('restored') !== -1),
    'the toast states that the failed favourites came back');
});

test('a successful bulk delete still removes the rows and does not restore', async () => {
  const run = makeThis(() => Promise.resolve(true));
  loadMethod().call(run.self, ['A', 'B']);
  await flush();
  assert.equal(run.state.items.map((p) => p.name).join(','), 'C',
    'succeeded rows stay deleted');
  assert.equal((run.saved[run.saved.length - 1] || []).join(','), 'C', 'storage holds the pruned list');
  assert.ok(run.toasts.some((m) => m.indexOf('Removed 2 favourite(s)') !== -1), 'success toast unchanged');
});

test('a partial failure restores only the rows the server still has', async () => {
  // rpc(method, name) — the name is the SECOND argument.
  const run = makeThis((_method, name) => (name === 'B' ? Promise.reject(new Error('nope')) : Promise.resolve(true)));
  loadMethod().call(run.self, ['A', 'B']);
  await flush();
  assert.equal(run.state.items.map((p) => p.name).join(','), 'B,C',
    'only the failed row returns; the succeeded one stays deleted');
});

test('mutation proof: without the restore block the failed rows stay gone', async () => {
  const run = makeThis(() => Promise.reject(new Error('offline')));
  loadMethod({ removeRestore: true }).call(run.self, ['A', 'B']);
  await flush();
  assert.equal(run.state.items.map((p) => p.name).join(','), 'C',
    'the mutant keeps the optimistic loss — the restore assertion above depends on the block');
});
