/**
 * GearClosetPanel.delete-tombstones.tests.js — the delete's READ half.
 *
 * WHY THIS EXISTS. The delete paths prune the local closet immediately and
 * persist it, then ask the server to do the same. Between those two moments —
 * and for as long as the request is queued, retrying, or aborted by the app
 * being closed mid-write — the server still answers `getGearLibraryFull` with
 * the rows the user has already thrown away. The boot fetch applied them, which
 * is the second half of the report this file is named for:
 *
 *   "we delete items locally but not on the server? … I restart, the app
 *    fetches again and I see a few remaining items."
 *
 * A tombstone is the record that turns "the local list lacks this name" into
 * "a server list MUST NOT put it back". Two halves are pinned here:
 *
 *   1. BEHAVIOUR (runtime): the filter drops a tombstoned name out of a
 *      server-shaped list AND out of the FIRST paint, matches by the canonical
 *      name key, and is released only by a genuine write-back (the refusal
 *      restore, the edit dialog, the import) — never by a stale local cache
 *      that happens to hold the deleted name.
 *   2. WIRING (source shape): where the tombstones are recorded relative to the
 *      prune and the request, and that they are cleared ONLY on an answer that
 *      says the row is gone. Those orderings are the whole fix — a tombstone
 *      written after the request, or cleared on any resolve, reinstates the bug
 *      with the record still present.
 *
 * Run: node src/panels/GearClosetPanel.delete-tombstones.tests.js
 */

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const RAW = fs.readFileSync(path.join(ROOT, 'src', 'panels', 'GearClosetPanel.mjs'), 'utf8');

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

/** The balanced `{...}` body beginning at the first `{` after `marker`. */
function bodyOf(marker, from = 0) {
  const at = SRC.indexOf(marker, from);
  assert.notEqual(at, -1, 'not found: ' + marker);
  const open = SRC.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < SRC.length; i += 1) {
    if (SRC[i] === '{') depth += 1;
    else if (SRC[i] === '}') { depth -= 1; if (depth === 0) return SRC.slice(open + 1, i); }
  }
  throw new Error('unbalanced block for ' + marker);
}

/**
 * The same, but scoped to an ALREADY-EXTRACTED slice. Several `api.rpc(
 * 'deleteGearItemServer')` sites exist and a module-wide `indexOf` picks the
 * first one, which made an earlier revision of this suite assert against the
 * batch branch while claiming to test the single-item one.
 */
function bodyIn(text, marker, from = 0) {
  const at = text.indexOf(marker, from);
  assert.notEqual(at, -1, 'not found in slice: ' + marker);
  const open = text.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') { depth -= 1; if (depth === 0) return text.slice(open + 1, i); }
  }
  throw new Error('unbalanced block in slice for ' + marker);
}

/**
 * The tombstone helper block, extracted for real execution. It is a contiguous
 * run of function declarations between the key constant and the ingest filter,
 * so brace-balancing the last one captures all of it; the dependencies it reads
 * from the panel's module scope are injected by the caller.
 */
const HELPER_BLOCK = (() => {
  const start = SRC.indexOf('var GC_TOMBSTONE_KEY');
  assert.notEqual(start, -1, 'the tombstone key constant is gone');
  // The block ends at `_paintableItems`, the PAINT seam. It must be executed
  // with the filter: the whole defect was that the first paint used a different
  // rule (none) than the fetch, so proving only the fetch respects the record
  // would leave the flash untested.
  const end = SRC.indexOf('function _paintableItems');
  const body = bodyOf('function _paintableItems');
  const close = SRC.indexOf(body, end) + body.length + 1;
  return SRC.slice(start, close);
})();

/**
 * Load the helper block with a fake environment. `local` is the LOCAL closet
 * (what `_readItems()` answers), `stored` seeds the tombstone key.
 */
function loadHelpers({ stored, local = [], closetStore = null }) {
  const backing = Object.assign({}, stored || {});
  const win = {
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(backing, k) ? backing[k] : null),
      setItem: (k, v) => { backing[k] = String(v); },
      removeItem: (k) => { delete backing[k]; },
    },
  };
  // The canonical name key, taken from the REAL module so this harness cannot
  // pass with a normalizer the app does not use.
  const nameKeySrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'gearNameKey.mjs'), 'utf8');
  const normSrc = /export\s+function\s+normGearName\s*\(n\)\s*\{[\s\S]*?\n\}/.exec(nameKeySrc);
  assert.ok(normSrc, 'normGearName is gone from src/services/gearNameKey.mjs');
  const normGearName = new Function(normSrc[0].replace(/^export\s+/, '') + '; return normGearName;')();
  const getItemName = (it) => {
    if (!it) return '';
    if (typeof it === 'string') return it.trim();
    return String(it.name || it.item || it.displayName || '').trim();
  };
  const factory = new Function(`return (function (window, _getItemName, _normItemName, _readItems, _closetStore, _bumpGcEpoch) {
    ${HELPER_BLOCK}
    return {
      GC_TOMBSTONE_KEY: GC_TOMBSTONE_KEY,
      GC_TOMBSTONE_TTL_MS: GC_TOMBSTONE_TTL_MS,
      _readDeleteTombstones: _readDeleteTombstones,
      _addDeleteTombstones: _addDeleteTombstones,
      _clearDeleteTombstones: _clearDeleteTombstones,
      _applyDeleteTombstones: _applyDeleteTombstones,
      _paintableItems: _paintableItems,
    };
  });`)();
  // `_bumpGcEpoch` is a module-scope side effect (it invalidates in-flight
  // reads), not part of the tombstone algorithm — injected as a no-op so the
  // extracted helpers run instead of throwing a ReferenceError.
  const api = factory(win, getItemName, normGearName, () => local, () => closetStore, () => {});
  return { api, backing };
}

const rows = (...names) => names.map((name) => ({ name, category: 'Other' }));
const liveKeys = (backing) => Object.keys(JSON.parse(backing.td_gear_closet_tombstones || '{}'));

test('a boot fetch cannot repaint a name whose delete is still owed', () => {
  const { api } = loadHelpers({
    stored: { td_gear_closet_tombstones: JSON.stringify({ rainshell: Date.now() }) },
    local: rows(),
  });
  const got = api._applyDeleteTombstones(rows('Rain Shell', 'Puffy Jacket'));
  assert.deepEqual(got.map((r) => r.name), ['Puffy Jacket'],
    'the tombstoned name came back — the boot fetch repainted an item the user already deleted, '
    + 'which is exactly the report this record exists for');
});

test('the filter matches by the canonical name key, not by spelling', () => {
  // The tombstone is written from the item the delete path held, and read
  // against a row the SERVER chose the spelling of. If those two do not meet on
  // one key, the record silently protects nothing.
  const { api } = loadHelpers({
    stored: { td_gear_closet_tombstones: JSON.stringify({ rainshell: Date.now() }) },
    local: rows(),
  });
  for (const variant of ['Rain Shell', 'rain shell', 'RAIN-SHELL', 'RainShell']) {
    assert.deepEqual(api._applyDeleteTombstones(rows(variant)).map((r) => r.name), [],
      'the row spelled "' + variant + '" slipped past its own tombstone — the record and the '
      + 'filter are using different name keys');
  }
});

test('a stale LOCAL copy cannot defeat the record (the strict rule)', () => {
  // The rule used to be "a tombstoned name that is also in the local closet is
  // not deleted". A stale cache makes that rule lie: a boot read (the pack
  // widget, the optimizer, a hydrated localStorage pair) writes the SERVER's
  // rows back into the closet, so the deleted name is suddenly "present
  // locally" and the fetch cleared its tombstone instead of hiding it.
  const { api, backing } = loadHelpers({
    stored: { td_gear_closet_tombstones: JSON.stringify({ rainshell: Date.now(), puffyjacket: Date.now() }) },
    local: rows('Rain Shell'),
  });
  const got = api._applyDeleteTombstones(rows('Rain Shell', 'Puffy Jacket'));
  assert.deepEqual(got.map((r) => r.name), [],
    'a name whose delete is still owed must stay hidden even though a stale cache holds it');
  assert.deepEqual(liveKeys(backing), ['rainshell', 'puffyjacket'],
    'the cache must not release the record — release belongs to the write-back site');
});

test('the FIRST paint already respects the record (no 104-row flash)', () => {
  // The mount paint read the raw cache, so a stale copy drew deleted rows until
  // the fetch resolved and repainted them out: "104 items, then empty half a
  // second later" (user report). The paint seam must answer the same filtered
  // list the fetch does, from the very first frame.
  const { api } = loadHelpers({
    stored: { td_gear_closet_tombstones: JSON.stringify({ rainshell: Date.now() }) },
    local: rows('Rain Shell', 'Puffy Jacket'),
  });
  assert.deepEqual(api._paintableItems().map((r) => r.name), ['Puffy Jacket'],
    'the paint seam still draws a row whose delete is owed — that is the flash');
});

test('the builder paints through the paint seam, not the raw cache', () => {
  const build = bodyOf('function _buildHtml(activityFilter)');
  assert.match(build, /var items = _paintableItems\(\)/,
    '_buildHtml reads the raw closet, so a stale cache is painted until the fetch resolves');
  // The builder legitimately reads the UNFILTERED list once, for the stable
  // global row index (`data-idx` resolves against `_readItems()`), so numbering
  // cannot shift when a row is hidden. What it must never do is derive the
  // painted rows from that read.
  assert.equal((build.match(/_readItems\(\)/g) || []).length, 1,
    'the raw closet is read exactly once, for the global index only');
  assert.doesNotMatch(build, /var items = _applyDeleteTombstones/,
    'the painted list must come from the seam, not a second inline copy of the filter rule');
  const seam = bodyOf('function _paintableItems()');
  assert.match(seam, /_applyDeleteTombstones\(_readItems\(\)\)/,
    'the paint seam must be the same filter the fetch uses — two rules would disagree on screen');
});

test('the refusal restore releases the record it is putting back on screen', () => {
  // The strict rule is only safe because a genuine write-back says so. The
  // restore runs when the server REFUSED the delete, so those names are not
  // deleted and must stop being hidden at the same moment they are written back.
  const restore = bodyOf('if (refusedNames && refusedNames.length)');
  assert.match(restore, /_clearDeleteTombstones\(refusedNames\)/,
    'the refusal restore restores items without releasing them — the paint filter would keep' +
    ' the items it just put back off screen');
});

test('a confirmed delete stops filtering, and nothing else does', () => {
  const { api, backing } = loadHelpers({
    stored: { td_gear_closet_tombstones: JSON.stringify({ rainshell: Date.now() }) },
    local: rows(),
  });
  assert.deepEqual(api._applyDeleteTombstones(rows('Rain Shell')), [],
    'precondition: while owed, the name is filtered');
  api._clearDeleteTombstones(['Rain Shell']);
  assert.deepEqual(api._applyDeleteTombstones(rows('Rain Shell')).map((r) => r.name), ['Rain Shell'],
    'after the server confirmed the row is gone, the same fetch must show it again — the record '
    + 'is done, and leaving it would hide a later re-add of the same name');
  assert.deepEqual(liveKeys(backing), [], 'the confirmed name must be gone from storage');
});

test('recording accepts both items and bare names, and is idempotent', () => {
  const { api, backing } = loadHelpers({ stored: {}, local: rows() });
  api._addDeleteTombstones(rows('Rain Shell'));
  api._addDeleteTombstones(['rain shell', 'Puffy Jacket']);
  assert.deepEqual(liveKeys(backing), ['rainshell', 'puffyjacket'],
    'items and names must resolve to the same canonical keys, written once each');
  const first = JSON.parse(backing.td_gear_closet_tombstones).rainshell;
  api._addDeleteTombstones(['Rain Shell']);
  assert.equal(typeof JSON.parse(backing.td_gear_closet_tombstones).rainshell, 'number',
    're-recording an owed name must be harmless (the delete paths can retry)');
  assert.ok(first > 0, 'and the recorded epoch must be a timestamp');
});

test('an untouched list is returned as-is (the filter is not in the hot path)', () => {
  const { api } = loadHelpers({ stored: {}, local: rows() });
  const items = rows('Rain Shell', 'Puffy Jacket');
  assert.equal(api._applyDeleteTombstones(items), items,
    'with nothing owed the same array must come back — this runs on every fetch and on the '
    + 'refusal-restore path, so it must not allocate or reorder when it has no work to do');
});

test('the ingest filter runs BEFORE the fetched list is painted or persisted', () => {
  const update = bodyOf('var updateWithItems = function (items)');
  const filterAt = update.indexOf('_applyDeleteTombstones(items)');
  const assignAt = update.indexOf('window.cachedGearItems = items');
  const persistAt = update.indexOf('_persistCloset(items)');
  assert.ok(filterAt > -1, 'the boot/re-fetch path does not consult the tombstones at all');
  assert.ok(filterAt < assignAt,
    'the fetched list reaches the visible closet before it is filtered — the items flash back '
    + 'on screen and are then removed, which is the report');
  assert.ok(filterAt < persistAt,
    'the unfiltered list is persisted, so the deleted items are written into the closet itself');
  assert.match(update, /items = _applyDeleteTombstones\(items\)/,
    'the filter must REPLACE the incoming list, not be called for its side effects');
});

test('the bulk delete records its tombstones with the prune, before any request', () => {
  const pruneAt = SRC.indexOf('var remaining = items.filter(function (it, idx)');
  assert.ok(pruneAt > -1, 'the bulk prune is gone');
  const tombAt = SRC.indexOf('_addDeleteTombstones(targetItems)', pruneAt);
  assert.ok(tombAt > -1, 'the bulk delete never records what it owes, so a fetch repaints it');
  assert.ok(tombAt - pruneAt < 900,
    'the tombstone must be written in the SAME synchronous block as the prune: a fetch that '
    + 'resolves in between would be applied with the record not yet in place');
  const rpcAt = SRC.indexOf("api.rpc('bulkModifyGearLibraryCsvServer'", pruneAt);
  assert.ok(rpcAt > -1 && tombAt < rpcAt,
    'the record must exist BEFORE the request goes out — an app closed mid-flight is the case '
    + 'this record is for');
});

test('the batch delete clears tombstones only for names the server did NOT report missing', () => {
  const batch = bodyOf('if (api && itemNames.length > 1)');
  const missingBranch = bodyOf('if (missingKeys[key])');
  assert.doesNotMatch(missingBranch, /confirmedNames/,
    'a name the server matched no row for is still owed — its tombstone must survive, because '
    + 'the item is still on the server under whatever spelling it actually has');
  assert.match(batch, /confirmedNames\.push\(entry\.name\)/,
    'the confirmed branch must collect the names the server really removed');
  const clearAt = batch.indexOf('_clearDeleteTombstones(confirmedNames)');
  assert.ok(clearAt > -1, 'the batch response must release the tombstones it confirmed');
  assert.ok(clearAt > batch.indexOf('if (missingKeys[key])'),
    'the release must be the non-missing path, not an unconditional cleanup after the call');
  const catchBody = bodyIn(batch, '.catch(function ()', batch.indexOf("api.rpc('bulkModifyGearLibraryCsvServer'"));
  assert.doesNotMatch(catchBody, /_clearDeleteTombstones/,
    'a transport failure must KEEP every tombstone: nothing was deleted, so everything is owed');
});

test('the single delete pairs its tombstone with the intent, and clears on the same answer', () => {
  const single = bodyOf('window.globalDeleteGearItemFromDetail = function (idx)');
  const addAt = single.indexOf('_addDeleteTombstones([nm])');
  const rpcAt = single.indexOf("api.rpc('deleteGearItemServer'");
  assert.ok(addAt > -1, 'the single delete records no tombstone');
  assert.ok(rpcAt > -1 && addAt < rpcAt,
    'the single delete must record BEFORE the request (the same write-ahead rule as the bulk path)');
  const thenBody = bodyIn(single, '.then(function (res)', rpcAt);
  assert.match(thenBody, /if \(!\(res && res\.persisted === false\)\) _clearDeleteTombstones\(\[nm\]\)/,
    'the tombstone must be released only when the server did NOT answer `persisted: false` — on a '
    + 'refusal the item is still there, and the restore path puts it back on screen');
});

test('a delete the queue GAVE UP ON stops hiding the row and tells the user', () => {
  // The silent half of the report: the queue retried a gear delete three times
  // and dropped it, while the tombstone kept hiding the row until its 7-day TTL
  // aged out. The item then reappeared with nothing to explain it — the user had
  // been told the delete was queued and had no reason to think otherwise. The
  // two records must end together.
  const at = SRC.indexOf("registerFailureHandler('gear_item_delete'");
  assert.notEqual(at, -1,
    'the panel never registers a gear_item_delete failure handler: an abandoned delete is silent '
    + 'and its tombstone hides the row until it ages out');
  const body = bodyIn(SRC.slice(at), 'function (item)');

  // The real `_esc`, so the escaping assertion below cannot pass on a copy.
  const esc = new Function('return (function _esc(s) {' + bodyOf('function _esc(s)') + '})')();
  const t = (key, fallback) => fallback || key;
  const cleared = [];
  const toasts = [];
  const remounts = [];
  const slot = { isConnected: true, _gearFetched: true };
  const win = {
    GearClosetPanel: { _slotEl: slot },
    globalShowToast: (msg, type) => toasts.push({ msg, type }),
  };
  // The REAL re-read seam, extracted: it must clear the fetch flag before
  // re-mounting, or the repaint is served from the cached list.
  const refreshFn = new Function('window', 'mount',
    'return (function _refreshAfterAdd() {' + bodyOf('function _refreshAfterAdd()') + '})'
  )(win, (el) => remounts.push(el));
  const run = new Function(
    'window', '_clearDeleteTombstones', '_refreshAfterAdd', '_t', '_esc', 'globalThis',
    'return function (item) {' + body + '};'
  )(win, (names) => cleared.push(...names), refreshFn, t, esc, {});

  run({ payload: { name: 'Puffy Jacket' }, attempts: 3 });
  assert.deepEqual(cleared, ['Puffy Jacket'],
    'the tombstone must be released the moment the queue gives up — continuing to hide the row is '
    + 'how the item "comes back on its own" days later');
  assert.equal(remounts.length, 1, 'a mounted panel must re-read the server so the row is on screen again');
  assert.equal(slot._gearFetched, false, 'the re-read must be forced, not served from the cached list');
  assert.equal(toasts.length, 1, 'and the user must be told, exactly once');
  assert.match(toasts[0].msg, /Could not delete/, 'the toast says what went wrong');
  assert.match(toasts[0].msg, /Puffy Jacket/, 'names the item');
  assert.match(toasts[0].msg, /still in your closet/, 'and states where it is now — it is NOT deleted');
  assert.equal(toasts[0].type, 'error', 'as an error, not a success');

  // An item name is user input and `globalShowToast` renders markup.
  toasts.length = 0;
  run({ payload: { name: '<img src=x onerror=alert(1)>' }, attempts: 3 });
  assert.equal(toasts.length, 1, 'a hostile name still gets its toast');
  assert.doesNotMatch(toasts[0].msg, /<img/, 'the name must be escaped before it reaches the toast');
  assert.match(toasts[0].msg, /&lt;img/, 'escaped, so it renders as text');

  // The other mount states: no panel open, and a malformed record.
  cleared.length = 0;
  toasts.length = 0;
  win.GearClosetPanel._slotEl = null;
  run({ payload: { name: 'Tarp' }, attempts: 3 });
  assert.deepEqual(cleared, ['Tarp'], 'the hiding stops even when the panel is not mounted');
  assert.equal(toasts.length, 1, 'and the user is still told');
  run({ payload: {} });
  assert.equal(toasts.length, 1, 'a record with no name is not reported as an item');
});

test('the replay releases the tombstone only after the call resolves', () => {
  const at = SRC.indexOf("registerHandler('gear_item_delete'");
  assert.ok(at > -1, 'the gear_item_delete replay handler is gone');
  const handler = SRC.slice(at, at + 700);
  assert.match(handler, /return api\.rpc\('deleteGearItemServer', payload\.name\)\.then\(function \(res\)/,
    'the replay must clear the tombstone from a `then`: a transport failure rejects and must leave '
    + 'it in place, or a delete that never landed would stop being owed a hiding');
  assert.match(handler, /_clearDeleteTombstones\(\[payload\.name\]\)/,
    'the replay is the delete\'s last chance to be confirmed, so it must release the record');
});
