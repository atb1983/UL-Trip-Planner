/**
 * CrewPanel.write-outcome.tests.js — a crew write the server refused.
 *
 * WHY THIS EXISTS (audit §7.4 D19, PR-SEP-12). `CrewPanel`'s three writers
 * answered success from BOTH branches:
 *
 *   .catch(function () { if (callback) callback(true); });   // "localStorage
 *                                                             //  succeeded"
 *   _deleteServerMember: both branches called back with true
 *   _persistOrder:      the catch called back with no error
 *
 * localStorage was the success oracle, so the cache could never disagree with
 * the UI while the server was authoritative on the next load. Adding a partner
 * showed the member, reported success, and the member was gone after a reload
 * or on another device with nothing having told the user.
 *
 * The suite executes the REAL function bodies (extracted from the panel source
 * and run in a vm with a mock `window.API.rpc`) and asserts the outcome
 * contract:
 *   - a REJECTED save/delete/order reports `{ ok: false }`, never `true`, and
 *     the rejected DELETE restores the row it removed (the roster must keep
 *     agreeing with the server);
 *   - a rejected toggle rolls the optimistic switch back;
 *   - no success toast is emitted on a rejected write (the exact D19 claim);
 *   - each refused write is queued in the outbox, so it survives a reload;
 *   - mutation proof: with the outcome check restored to the old
 *     `callback(true)`, the first assertion fails.
 *
 * Run: node src/panels/CrewPanel.write-outcome.tests.js
 */

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const PANEL = path.join(__dirname, 'CrewPanel.mjs');
const RAW = fs.readFileSync(PANEL, 'utf8');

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

// ── The mutant: the D19 defect itself ───────────────────────────────────
// The old save writer's catch answered `true` ("localStorage save succeeded,
// don't block UI"). Rebuilding that exact line reproduces the defect: the
// refusal is announced as a landed write.
const REFUSAL_LINE = /var queued = _queueCrewWrite\('crew\.save'[^\n]*\n\s*done\(_writeOutcome\(false, queued \? 'offline' : 'server-rejected'\)\);/;

/** Extract `function <name>(…) {…}` by brace balance. */
function fnSource(name, opts) {
  const marker = 'function ' + name + '(';
  const at = SRC.indexOf(marker);
  assert.notEqual(at, -1, name + ' found in CrewPanel.mjs');
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        let out = SRC.slice(at, i + 1);
        if (opts && opts.mutant) {
          const before = out;
          out = out.replace(REFUSAL_LINE, 'if (callback) callback(true);');
          assert.notEqual(out, before, 'mutation: the refusal branch was not found in ' + name);
        }
        return out;
      }
    }
  }
  throw new Error('unbalanced ' + name);
}

/**
 * Sandbox with the writers, `_deleteMember`, `_toggleActive`, `_moveMember`
 * and their dependencies. `rejectAll` makes every RPC fail, which is the
 * "the server did not take it" case D19 is about.
 */
function harness(options) {
  const opts = options || {};
  const state = { toasts: [], queued: [], rpcCalls: [], saved: [] };
  const members = [
    { memberId: '__self__', type: 'explorer', name: 'You', isActive: true, sortOrder: 0 },
    { memberId: 'exp-a', type: 'explorer', name: 'Ana', isActive: true, sortOrder: 1 },
    { memberId: 'exp-c', type: 'explorer', name: 'Cleo', isActive: true, sortOrder: 2 },
    { memberId: 'prt-b', type: 'partner', name: 'Rex', isActive: true, sortOrder: 3 },
  ];
  const store = {};
  const localStorage = {
    _d: store,
    getItem(k) { return this._d[k] == null ? null : this._d[k]; },
    setItem(k, v) { this._d[k] = String(v); state.saved.push(k); },
  };
  const sandbox = {
    console,
    Promise,
    setTimeout: () => 0,
    localStorage,
    __USER_MEMBER_ID: '__self__',
  };
  sandbox.window = sandbox;
  sandbox.globalShowToast = (msg, kind) => { state.toasts.push({ msg: String(msg), kind: kind || null }); };
  sandbox.globalRefreshTopbarData = () => {};
  sandbox.API = {
    rpc(method) {
      state.rpcCalls.push(method);
      if (opts.rejectAll) return Promise.reject(new Error('offline'));
      return Promise.resolve({ ok: true });
    },
  };
  sandbox.OfflineOutbox = {
    enqueue(kind, payload, o) { state.queued.push({ kind, payload, idem: o && o.idempotencyKey }); return Promise.resolve({}); },
  };
  sandbox.isOfflineSupportAllowed = () => (opts.offlineSupport !== false);

  // The seam the writers need, plus the small neighbours the extracted
  // functions call. Stubs only — the assertions read `state`, not these.
  const prelude = [
    // Seed FIRST — `var _allMembers` reads it on the next line.
    '__members = ' + JSON.stringify(members) + ';',
    'var _allMembers = __members;',
    'var USER_MEMBER_ID = "__self__";',
    'var _saveLocalCalls = 0, _softRefreshCalls = 0, _refreshActiveUICalls = 0;',
    'function _isSelf(m) { return m && m.memberId === USER_MEMBER_ID; }',
    'function _explorers() { return _allMembers.filter(function (m) { return m.type === "explorer"; }); }',
    'function _partners() { return _allMembers.filter(function (m) { return m.type === "partner"; }); }',
    'function _activeCount() { return _allMembers.filter(function (m) { return m.isActive !== false; }).length; }',
    'function _saveToLocal(m) { var l = m.type === "partner" ? _partners() : _explorers(); var i = -1;',
    '  for (var k = 0; k < l.length; k++) { if (l[k].memberId === m.memberId) { i = k; break; } }',
    '  if (i >= 0) { l[i] = m; } else { l.push(m); } _saveLocal(_explorers(), _partners()); }',
    'function _saveLocal() { _saveLocalCalls++; }',
    'function _softRefresh() { _softRefreshCalls++; }',
    'function _refreshActiveUI() { _refreshActiveUICalls++; }',
    'function _t(k, f) { return f || k; }',
  ].join('\n');

  vm.createContext(sandbox);
  vm.runInContext(prelude, sandbox);
  const mutant = opts.mutant;
  for (const name of ['_writeOutcome', '_queueCrewWrite', '_persistMember', '_deleteServerMember', '_persistOrder', '_deleteMember', '_toggleActive', '_moveMember']) {
    // The D19 mutant belongs to ONE function — the save writer's catch. The
    // others have no `.catch(function () { callback(true) })` to strip, and
    // asserting the strip on them would fail for the wrong reason.
    vm.runInContext(name + ' = ' + fnSource(name, mutant && name === '_persistMember' ? { mutant: true } : undefined) + ';', sandbox);
  }
  return { sandbox, state, members };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));
const settle = async (h) => { await flush(); await flush(); await flush(); };

// ── The writers ─────────────────────────────────────────────────────────

test('_persistMember reports the server\'s refusal instead of claiming success', async () => {
  const h = harness({ rejectAll: true });
  let outcome = null;
  h.sandbox._persistMember({ memberId: 'exp-c', type: 'partner', name: 'Nova' }, (o) => { outcome = o; });
  await settle(h);

  assert.deepEqual(h.state.rpcCalls, ['saveCrewMember'], 'the save really was attempted');
  assert.notEqual(outcome, true, 'the callback is no longer a bare true (the D19 shape)');
  assert.equal(outcome.ok, false, 'a rejected save reports ok:false');
  assert.ok(outcome.reason, 'the outcome names WHY it failed (' + outcome.reason + ')');
});

test('a rejected write is queued, so an offline edit survives a reload', async () => {
  const h = harness({ rejectAll: true });
  h.sandbox._persistMember({ memberId: 'exp-c', type: 'explorer', name: 'Nova' }, () => {});
  h.sandbox._deleteServerMember('exp-a', () => {});
  h.sandbox._persistOrder(() => {});
  await settle(h);

  const kinds = h.state.queued.map((q) => q.kind);
  assert.deepEqual(kinds, ['crew.save', 'crew.delete', 'crew.reorder'],
    'each refused crew write is queued in the outbox');
  const del = h.state.queued.find((q) => q.kind === 'crew.delete');
  assert.deepEqual(Array.from(del.payload), ['exp-a'], 'the queued delete carries the memberId');
  assert.equal(del.idem, 'crew.delete::exp-a',
    'the queued delete is keyed by memberId, so replay is idempotent by id');
});

test('a refused DELETE restores the row — the roster keeps agreeing with the server', async () => {
  const h = harness({ rejectAll: true });
  const before = h.sandbox._allMembers.map((m) => m.memberId);
  h.sandbox._deleteMember(1); // remove Ana
  await settle(h);

  const after = h.sandbox._allMembers.map((m) => m.memberId);
  assert.deepEqual(Array.from(after), Array.from(before),
    'a removal the server refused is rolled back, not left as an invisible local-only delete');
  assert.equal(h.state.toasts.some((t) => /not removed/i.test(t.msg)), true,
    'the user is told the member was NOT removed (got ' + JSON.stringify(h.state.toasts) + ')');
  assert.equal(h.state.toasts.some((t) => t.kind === 'success'), false,
    'no success toast covers a refused delete');
});

test('a refused reorder reports instead of being silently accepted', async () => {
  const h = harness({ rejectAll: true });
  // Ana (index 1) moves down: legal, because there are three explorers.
  h.sandbox._moveMember(1, 'down');
  await settle(h);
  assert.deepEqual(h.state.rpcCalls, ['reorderCrewMembers'], 'the reorder really was attempted');
  assert.ok(h.state.queued.some((q) => q.kind === 'crew.reorder'),
    'the refused order is queued for replay');
  assert.equal(h.state.toasts.some((t) => t.kind === 'warning'), true,
    'the refused order is reported (got ' + JSON.stringify(h.state.toasts) + ')');
  assert.equal(h.state.toasts.some((t) => /order/i.test(t.msg) && t.kind === 'success'), false,
    'no success toast covers a refused order');
});

test('a refused toggle rolls the switch back to the server\'s value', async () => {
  const h = harness({ rejectAll: true });
  const ana = () => h.sandbox._allMembers.find((m) => m.memberId === 'exp-a');
  assert.equal(ana().isActive, true, 'precondition: Ana starts active');
  h.sandbox._toggleActive('exp-a');
  await settle(h);
  assert.equal(ana().isActive, true,
    'the optimistic toggle is reverted, so the ring cannot show a state the server refused');
  assert.equal(h.state.queued.some((q) => q.kind === 'crew.save'), true,
    'the refused toggle is queued as the save it is');
});

test('a SUCCESSFUL write still reports ok:true and queues nothing', async () => {
  const h = harness({});
  let outcome = null;
  h.sandbox._persistMember({ memberId: 'exp-c', type: 'explorer', name: 'Nova' }, (o) => { outcome = o; });
  await settle(h);

  assert.equal(outcome.ok, true, 'a landed write still reports success');
  assert.deepEqual(h.state.queued, [], 'nothing is queued when the server took it');
});

// ── Anti-no-op floor ────────────────────────────────────────────────────

test('mutation: with the old callback(true) catch restored, the refusal is reported as success', async () => {
  const h = harness({ rejectAll: true, mutant: true });
  let outcome = null;
  h.sandbox._persistMember({ memberId: 'exp-c', type: 'explorer', name: 'Nova' }, (o) => { outcome = o; });
  await settle(h);

  // This is D19 reproduced: the catch answers `true`, so the caller believes
  // the write landed. The assertion above is what prevents it shipping.
  assert.equal(outcome, true,
    'mutant: the old catch answers true — the refusal is announced as saved');
});
