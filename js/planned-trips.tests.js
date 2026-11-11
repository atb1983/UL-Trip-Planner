/**
 * js/planned-trips.tests.js — the user's FUTURE trips store.
 *
 * Run: node js/planned-trips.tests.js
 *
 * What is worth asserting, in a store whose whole job is "the list is the same
 * list everywhere":
 *
 *  1. NORMALIZE is one boundary. A record with no name or no ISO start date is
 *     DROPPED (null), never rendered as a blank row; numbers are coerced and
 *     bounded; an id is generated once and kept.
 *  2. THE DEVICE COPY round-trips, sorts soonest-first and survives corrupt bytes.
 *  3. A WRITE PERSISTS through the ALLOWLISTED method. The method names and the
 *     outbox kinds are asserted against `server/rpc-schemas.js` and
 *     `js/offline-outbox.mjs` themselves — a rename on either side has to fail
 *     here, not in production.
 *  4. A FAILED PERSIST IS QUEUED, not reported as saved. Offline, the record is
 *     still on the device AND the outbox holds the replay, with an idempotency
 *     key derived from the record's own id (which is what makes the replay safe).
 *  5. REFRESH takes the server's answer WITHOUT discarding a trip that has not
 *     reached the server yet (unconfirmed this session, or pending in the
 *     outbox) — and does discard one that is neither. A trip that appears in the
 *     server's list is CONFIRMED, so a later list without it wins.
 *  6. A store with nowhere to queue says so (`sync-failed`) instead of silently
 *     losing the delivery record.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(__dirname, 'planned-trips.mjs'), 'utf8');

// ── The fake browser ─────────────────────────────────────────────────────────
function makeLocalStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

/** The versioned adapter, mirroring the real one's namespaced key. */
function makeStorage(localStorage) {
  const PREFIX = 'tripdialed.storage.v1.';
  return {
    get: (k, fallback) => {
      const raw = localStorage.getItem(PREFIX + k);
      if (raw == null) return fallback;
      try { return JSON.parse(raw); } catch (_) { return fallback; }
    },
    set: (k, v) => { localStorage.setItem(PREFIX + k, JSON.stringify(v)); },
    remove: (k) => { localStorage.removeItem(PREFIX + k); },
  };
}

/**
 * Make a fake window the ACTIVE one. The store resolves `window` at CALL time on
 * purpose (an inlined consumer reads a bridge at call time), so the binding has to
 * stay installed — never restored between the groups.
 */
function makeEnv(opts) {
  opts = opts || {};
  const localStorage = makeLocalStorage();
  const events = [];
  const enqueued = [];
  const rpcCalls = [];
  const win = {
    localStorage,
    TripDialedStorage: makeStorage(localStorage),
    PluginEventBus: {
      on: (plugin, type, cb) => { events.push({ plugin, type, subscribe: cb }); return () => {}; },
      emit: (plugin, type, payload) => { events.push({ plugin, type, payload }); },
    },
    API: {
      rpc: (...args) => {
        rpcCalls.push(args);
        return opts.rpcError ? Promise.reject(new Error(opts.rpcError)) : Promise.resolve({ success: true });
      },
    },
  };
  if (!opts.noOutbox) {
    win.OfflineOutbox = {
      enqueue: (kind, payload, o) => {
        enqueued.push({ kind, payload, opts: o });
        return Promise.resolve({ id: 'ob-1' });
      },
      pending: () => Promise.resolve(opts.pending || []),
    };
  }
  globalThis.window = win;
  return { win, localStorage, events, enqueued, rpcCalls };
}

// `require(esm)` is supported on this repo's Node floor and the module registry
// caches it, so the namespace is loaded ONCE and every group drives the same
// functions against whichever fake window is active.
const store = require('./planned-trips.mjs');
const PT = {
  KEY: store.plannedTripsKey(),
  MAX: 200,
  list: store.listPlannedTrips,
  get: store.getPlannedTrip,
  refresh: store.refreshPlannedTrips,
  save: store.savePlannedTrip,
  remove: store.removePlannedTrip,
  normalize: store.normalizePlannedTrip,
  subscribe: store.subscribePlannedTrips,
};

const DAY = (offset) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

let pass = 0;
let fail = 0;
const failures = [];
function t(cond, msg) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(msg);
}
function group(name) { console.log('\n' + name); }

async function run() {
  // ── 1. normalize is ONE boundary ───────────────────────────────────────────
  group('1. normalize: name + ISO start date are required, numbers are bounded');
  {
    makeEnv();
    t(PT.normalize(null) === null, 'null is not a trip');
    t(PT.normalize({ name: 'No date' }) === null, 'a trip with no start date is dropped');
    t(PT.normalize({ name: '   ', startDate: DAY(1) }) === null, 'a blank name is dropped');
    t(PT.normalize({ name: 'Bad', startDate: '02/11/2026' }) === null, 'a non-ISO date is dropped');

    const rec = PT.normalize({
      name: '  Picos traverse  ', activity: 'hiking', startDate: DAY(30),
      durationDays: '4', distanceKm: '41.5', elevationGain: 1200,
      location: ' Picos de Europa ', description: ' late season ',
      userId: 'attacker', _id: 'nope', createdAt: 'nope',
    });
    t(rec && rec.name === 'Picos traverse', 'the name is trimmed');
    t(rec.durationDays === 4 && rec.distanceKm === 41.5 && rec.elevationGain === 1200,
      'typed numbers become numbers');
    t(rec.location === 'Picos de Europa' && rec.description === 'late season', 'text fields are trimmed');
    t(rec.userId === undefined && rec._id === undefined && rec.createdAt === undefined,
      'a client-supplied identity/audit field is not carried into the record');
    t(typeof rec.id === 'string' && rec.id.length > 0, 'an id is generated when none is given');
    t(PT.normalize(rec).id === rec.id, 'the generated id is stable across normalisation');
    t(!('durationDays' in PT.normalize({ name: 'x', startDate: DAY(1), durationDays: '-2' })),
      'a negative span is dropped rather than stored');
    t(!('distanceKm' in PT.normalize({ name: 'x', startDate: DAY(1), distanceKm: 'abc' })),
      'a non-numeric distance is dropped');
    t(!('elevationGain' in PT.normalize({ name: 'x', startDate: DAY(1), elevationGain: 1e9 })),
      'an out-of-range elevation is dropped');
    t(PT.normalize({ name: 'x'.repeat(300), startDate: DAY(1) }).name.length === 200,
      'an over-long name is bounded, not stored whole');
  }

  // ── 2. the device copy ─────────────────────────────────────────────────────
  group('2. list/save/remove: the device copy round-trips, soonest first');
  {
    const env = makeEnv();
    const later = PT.save({ name: 'Later', startDate: DAY(40) });
    const sooner = PT.save({ name: 'Sooner', startDate: DAY(3) });
    t(later && sooner, 'both trips are stored');
    const rows = PT.list();
    t(rows.length === 2, 'the list holds both trips (' + rows.length + ')');
    t(rows[0].name === 'Sooner' && rows[1].name === 'Later', 'the list is sorted soonest first');
    t(PT.get(sooner.id).name === 'Sooner', 'a trip is read back by id');
    t(PT.get('nope') === null, 'an unknown id answers null');

    PT.save({ id: sooner.id, name: 'Sooner (revised)', startDate: DAY(3) });
    t(PT.list().length === 2, 'editing a trip updates it — it does not add a second row');
    t(PT.get(sooner.id).name === 'Sooner (revised)', 'the edit is what is stored');

    t(PT.remove(sooner.id) === true, 'a stored trip is removed');
    t(PT.list().length === 1, 'the list shrank by one');
    t(PT.remove(sooner.id) === false, 'removing it again is a no-op, not an error');
    t(PT.remove('') === false, 'an empty id removes nothing');
    t(PT.save({ name: '', startDate: DAY(1) }) === null, 'an unusable record is refused by the writer');

    env.localStorage.setItem('tripdialed.storage.v1.td_planned_trips', '{not json');
    t(PT.list().length === 0, 'a corrupt device copy reads as an empty list');
    env.localStorage.setItem('tripdialed.storage.v1.td_planned_trips', JSON.stringify([{ name: 'no date' }, 'junk']));
    t(PT.list().length === 0, 'unusable rows in the device copy are dropped');
  }

  // ── 3. the write goes through the allowlisted method ───────────────────────
  group('3. persistence: the methods and outbox kinds are the ones the app declares');
  {
    const env = makeEnv();
    const rec = PT.save({ name: 'Ridge', startDate: DAY(10) });
    t(env.rpcCalls.length === 1 && env.rpcCalls[0][0] === 'savePlannedTrip',
      'a save calls the allowlisted savePlannedTrip');
    t(env.rpcCalls[0][1] && env.rpcCalls[0][1].id === rec.id,
      'the saved record carries its own id (the server upserts on it)');

    PT.remove(rec.id);
    const del = env.rpcCalls.filter((c) => c[0] === 'deletePlannedTrip');
    t(del.length === 1 && del[0][1] === rec.id, 'a delete calls the allowlisted deletePlannedTrip by id');

    await PT.refresh();
    t(env.rpcCalls.some((c) => c[0] === 'listPlannedTrips'),
      'refresh reads through listPlannedTrips (a typo here is "no trips on a fresh device")');

    const schemas = fs.readFileSync(path.join(ROOT, 'server', 'rpc-schemas.js'), 'utf8');
    const allowBlock = schemas.slice(schemas.indexOf('const rpcSchemas = {'));
    for (const method of ['listPlannedTrips', 'savePlannedTrip', 'deletePlannedTrip']) {
      t(new RegExp('(^|\\n)\\s*' + method + ',').test(allowBlock), method + ' is in the server allowlist');
    }
    const outbox = fs.readFileSync(path.join(__dirname, 'offline-outbox.mjs'), 'utf8');
    t(/'planned\.save': 'savePlannedTrip'/.test(outbox), 'the outbox replays planned.save through savePlannedTrip');
    t(/'planned\.delete': 'deletePlannedTrip'/.test(outbox), 'the outbox replays planned.delete through deletePlannedTrip');
    t(/td_planned_trips/.test(SRC), 'the device copy has its own key');
    t(/'td_planned_trips'/.test(fs.readFileSync(path.join(__dirname, 'trip-dialed-storage.mjs'), 'utf8')),
      'and that key is declared USER-OWNED (a sign-out wipes it)');
    t(/'td_planned_trips'/.test(fs.readFileSync(path.join(ROOT, 'src', 'auth', 'Login.html'), 'utf8')),
      'and the standalone auth page mirrors the same owned key');
  }

  // ── 4. a failed persist is queued, never reported as saved ────────────────
  group('4. offline: the write stays local AND is queued for replay');
  {
    const env = makeEnv({ rpcError: 'offline' });
    const rec = PT.save({ name: 'Offline plan', startDate: DAY(20) });
    t(!!rec, 'the save still returns the stored record (the write is optimistic)');
    t(PT.list().length === 1, 'and it is on the device immediately');

    await Promise.resolve();
    t(env.enqueued.length === 1 && env.enqueued[0].kind === 'planned.save',
      'the failed persist is queued as planned.save');
    t(env.enqueued[0].payload[0].name === 'Offline plan', 'the queued payload is the record');
    t(env.enqueued[0].opts.idempotencyKey === 'planned.save::' + rec.id,
      'the idempotency key is the record id — what makes the replay update instead of duplicate');

    PT.remove(rec.id);
    await Promise.resolve();
    const del = env.enqueued.filter((e) => e.kind === 'planned.delete');
    t(del.length === 1 && del[0].opts.idempotencyKey === 'planned.delete::' + rec.id,
      'an offline delete is queued with the same keyed shape');
    t(PT.list().length === 0, 'and the device copy already reflects it');

    // A store with nowhere to queue must SAY so rather than drop the delivery
    // record — the trip is on the device, but the server has never heard of it.
    const bare = makeEnv({ rpcError: 'offline', noOutbox: true });
    PT.save({ name: 'No outbox', startDate: DAY(5) });
    await Promise.resolve();
    const failed = bare.events.filter((e) => e.type === 'sync-failed');
    t(failed.length === 1 && failed[0].payload && failed[0].payload.id,
      'a store with no outbox announces sync-failed with the record id');
    t(bare.events.some((e) => e.type === 'changed'), 'and the local write was still announced');
    t(bare.events.every((e) => e.plugin === 'planned-trips'), 'every event comes off the store\'s own channel');
  }

  // ── 5. refresh: the server wins, EXCEPT for undelivered trips ─────────────
  group('5. refresh: server authoritative, local kept only while undelivered');
  const serverRow = { id: 'srv-1', name: 'From the server', activity: 'walk', startDate: DAY(7) };

  {
    // (a) nothing local → the server's list IS the answer
    const env = makeEnv();
    env.win.API.rpc = () => Promise.resolve([serverRow]);
    const rows = await PT.refresh();
    t(rows.length === 1 && rows[0].id === 'srv-1',
      "the server's list is the answer (" + rows.map((r) => r.id).join(',') + ')');
    t(PT.list().length === 1 && PT.list()[0].id === 'srv-1', 'and the device copy follows it');
    t(rows[0].userId === undefined, 'the DTO is normalised, so no server-only field leaks into the UI');
  }

  {
    // (b) a trip created OFFLINE this session survives the next refresh, and is
    //     confirmed the moment the server's list contains it.
    const env = makeEnv({ rpcError: 'offline' });
    const mine = PT.save({ name: 'Made offline', startDate: DAY(9) });
    env.win.API.rpc = () => Promise.resolve([serverRow]);
    const rows = await PT.refresh();
    t(rows.length === 2, 'a trip created offline is not discarded by a refresh that has never seen it');
    t(rows.some((r) => r.id === mine.id), 'and it is still there by id');

    env.win.API.rpc = () => Promise.resolve([serverRow, { id: mine.id, name: 'Made offline', startDate: DAY(9) }]);
    const confirmed = await PT.refresh();
    t(confirmed.length === 2, 'once the server has it, the list is the union of one id each');

    env.win.API.rpc = () => Promise.resolve([serverRow]);
    const afterDelete = await PT.refresh();
    t(afterDelete.length === 1 && afterDelete[0].id === 'srv-1',
      'and a later server list without it now wins (the delivery is acknowledged)');
  }

  {
    // (c) neither unconfirmed nor pending → the server wins (a delete elsewhere
    //     has to take effect on this device).
    const env = makeEnv({ pending: [] });
    env.win.TripDialedStorage.set('td_planned_trips', [{ id: 'ghost', name: 'Deleted elsewhere', startDate: DAY(3) }]);
    env.win.API.rpc = () => Promise.resolve([serverRow]);
    const rows = await PT.refresh();
    t(rows.length === 1 && rows[0].id === 'srv-1',
      'a trip the server does not have, with nothing waiting to deliver it, is dropped');
  }

  {
    // (d) still queued in the outbox → kept, even though this session never
    //     confirmed it (the tab was closed before the flush).
    const env = makeEnv({ pending: [{ kind: 'planned.save', idempotencyKey: 'planned.save::queued-1' }] });
    env.win.TripDialedStorage.set('td_planned_trips', [{ id: 'queued-1', name: 'Still queued', startDate: DAY(4) }]);
    env.win.API.rpc = () => Promise.resolve([serverRow]);
    const rows = await PT.refresh();
    t(rows.length === 2 && rows.some((r) => r.id === 'queued-1'),
      'a trip the outbox is still holding is kept across a refresh');
  }

  {
    // (e) a failing read leaves the device copy alone
    const env = makeEnv({ rpcError: 'offline' });
    PT.save({ name: 'Kept', startDate: DAY(1) });
    const rows = await PT.refresh();
    t(rows.length === 1 && rows[0].name === 'Kept', 'a failed refresh answers the device copy');
  }

  // ── 6. the bridge ────────────────────────────────────────────────────────
  group('6. the frozen bridge is the documented surface');
  {
    const env = makeEnv();
    // The panel is an INLINED include: the shell loads this file as a module
    // script and the panel reads the bridge at call time. Evaluate the real source
    // the way the shell does (ESM keywords stripped) so the assertion is about the
    // shipped string, not about a hand-built object.
    const vm = require('node:vm');
    const sandbox = { console };
    sandbox.window = env.win;
    vm.createContext(sandbox);
    vm.runInContext(SRC.replace(/^\s*export\s+/gm, ''), sandbox, { filename: 'planned-trips.mjs' });
    const bridge = env.win.PlannedTrips;
    t(!!bridge, 'loading the module publishes window.PlannedTrips for the inlined panel');
    t(bridgeShape(bridge), 'the bridge exposes the documented verbs (and the store key)');
    t(bridge.KEY === 'td_planned_trips', 'the bridge names the real device key');
    t(Object.isFrozen(bridge), 'and it is frozen — a consumer cannot replace a verb');
    // The colour vocabulary crosses this bridge too: the panel is an inlined
    // include that cannot import the const, and a bare `COLOR_PALETTE` read in
    // the browser is a ReferenceError that took the future-trip form down with
    // it. Frozen COPY — a consumer must not widen what cleanColor accepts.
    t(Array.isArray(bridge.palette) && bridge.palette.join(',') === 'accent,success,warning,critical,indigo,purple',
      'the palette crosses the bridge (the form\u2019s colour select reads the store\u2019s own list)');
    t(Object.isFrozen(bridge.palette), 'and the palette is frozen — a consumer cannot widen the vocabulary');
    const off = PT.subscribe(() => {});
    t(typeof off === 'function', 'subscribe answers an unsubscribe function even with no bus events');
  }

  if (fail > 0) {
    console.error('\nplanned-trips.tests.js FAILED (' + fail + ' assertion(s)):');
    for (const f of failures) console.error('  ✗ ' + f);
    process.exitCode = 1;
    return { pass, fail, failures };
  }
  console.log('\nplanned-trips.tests.js: ' + pass + ' assertions passed');
  return { pass, fail, failures };
}

function bridgeShape(bridge) {
  if (!bridge) return false;
  const required = ['KEY', 'MAX', 'list', 'get', 'refresh', 'save', 'remove', 'normalize', 'subscribe'];
  return required.every((k) => bridge[k] !== undefined);
}

if (require.main === module) {
  run().then((r) => {
    assert.ok(r && typeof r.fail === 'number', 'the suite reported a summary');
  }).catch((err) => {
    console.error('planned-trips.tests.js crashed:', (err && err.stack) || err);
    process.exit(1);
  });
}

module.exports = { run };
