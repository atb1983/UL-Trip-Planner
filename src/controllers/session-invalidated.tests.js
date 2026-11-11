/**
 * src/controllers/session-invalidated.tests.js
 * ─────────────────────────────────────────────────────────────────────────
 * Unit tests for the deleted-user / expired-session sign-out (user request:
 * "if the user was deleted from MongoDB the app needs to detect this
 * situation and sign out"). The server already 401s / returns
 * authenticated:false for a session whose user no longer exists, so the
 * client-side seams under test are:
 *
 *   1. globalHandleSessionInvalidated (ModalsController.html) — the silent
 *      sign-out: clears stale identity, wipes local user-owned data +
 *      caches, POSTs the server logout, navigates to the landing page, and
 *      never re-runs (one per page life).
 *   2. globalUpdateUserInfo (ModalsController.html) — when /api/auth/check
 *      returns unauthenticated while the client believed it was signed in
 *      (identity cache populated), it hands off to the silent sign-out.
 *      Anonymous boots (no identity) must NOT sign out.
 *
 * The extracted regions wire the REAL globalHandleSessionInvalidated onto
 * window (the region's own window assignment), so assertions check the
 * observable effects of the silent logout (identity cleared, local data
 * wiped, logout POSTed) rather than a stubbed handler.
 *
 * Runs the two real function regions (extracted from the classic script) in
 * a vm sandbox — same harness pattern as ModalsController.tests.js.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const CONTROLLER_SRC = fs.readFileSync(path.join(__dirname, 'ModalsController.html'), 'utf8');

// Extract the silent-logout + session-invalidated region.
const silentMatch = CONTROLLER_SRC.match(
  /function _runSilentLogout\(\)[\s\S]*?window\.globalHandleSessionInvalidated = globalHandleSessionInvalidated;/
);
if (!silentMatch) throw new Error('could not extract _runSilentLogout/globalHandleSessionInvalidated source');
const silentExecutable = silentMatch[0];

// Extract the user-info check function.
const userInfoMatch = CONTROLLER_SRC.match(
  /function globalUpdateUserInfo\(\)[\s\S]*?window\.globalUpdateUserInfo = globalUpdateUserInfo;/
);
if (!userInfoMatch) throw new Error('could not extract globalUpdateUserInfo source');
const userInfoExecutable = userInfoMatch[0];

let passed = 0;
let failed = 0;

async function it(name, fn) {
  try {
    await fn();
    console.log('  ✅ ' + name);
    passed++;
  } catch (e) {
    console.error('  ❌ ' + name + ': ' + (e && e.message ? e.message : String(e)));
    failed++;
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

function makeHarness(opts) {
  const o = opts || {};
  const calls = {
    resetOwned: 0,
    appCacheClear: 0,
    idbDelete: 0,
    outboxClear: 0,
    logoutFetches: [],
    apiKeyStatusRefills: 0,
  };
  const fetchImpl = o.fetch || function () { return Promise.resolve({ ok: true, json: function () { return Promise.resolve({}); } }); };
  const win = {
    TripDialedStorage: { resetOwned: function () { calls.resetOwned++; } },
    AppCache: { clear: function () { calls.appCacheClear++; } },
    OfflineOutbox: {
      clear: function () {
        calls.outboxClear++;
        return o.outboxClear ? o.outboxClear() : Promise.resolve();
      },
    },
    top: null, // self-referential below
    location: { href: '' },
  };
  win.top = win; // top-most navigation target (no iframe in tests)
  const sandbox = {
    window: win,
    // DOM stub — globalUpdateUserInfo's authenticated branch touches the
    // user-info elements; returning null / [] keeps it a harmless no-op.
    document: {
      getElementById: function () { return null; },
      querySelectorAll: function () { return []; },
    },
    localStorage: {
      _store: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._store, k) ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = String(v); },
      removeItem(k) { delete this._store[k]; },
      clear() { this._store = {}; },
    },
    indexedDB: { deleteDatabase: function (name) { calls.idbDelete++; return {}; } },
    fetch: function (url, opts2) {
      if (String(url).indexOf('/api/auth/logout') !== -1) {
        calls.logoutFetches.push({ url, method: opts2 && opts2.method });
        return Promise.resolve({ ok: true });
      }
      return fetchImpl(url, opts2);
    },
    console: { log: function () {}, warn: function () {}, error: function () {}, info: function () {}, debug: function () {} },
    console,
  };
  win.__userIdentity = o.initialIdentity !== undefined ? o.initialIdentity : undefined;
  if (o.initialCurrentUser !== undefined) win.currentUser = o.initialCurrentUser;
  // API-key status cache seeds (persistence-fix regression tests). The real
  // region only consults window.*, so seeding on win is what matters.
  if (o.apiKeyStatus !== undefined) win.__apiKeyStatus = o.apiKeyStatus;
  if (o.apiKeysIsDev !== undefined) win.__developerEnvApiKeysIsDev = o.apiKeysIsDev;
  // Stub the avatar updater (called unguarded in the authenticated branch).
  win.globalUpdateUserAvatar = function () {};
  // Count refills of the status cache — the persistence fix makes
  // globalUpdateUserInfo re-fire the status fetch when the cache is empty
  // (boot-time 302 before auth resolved) even when the dev flag is unchanged.
  win.globalFetchDeveloperEnvApiKeys = function () {
    calls.apiKeyStatusRefills++;
    return Promise.resolve({});
  };
  sandbox.globalThis = sandbox;
  sandbox.__calls = calls;
  vm.createContext(sandbox);
  vm.runInContext(silentExecutable + '\n' + userInfoExecutable, sandbox);
  return sandbox;
}

(async function run() {
  console.log('src/controllers/session-invalidated.tests.js — running assertions\n');

  // 1. Silent sign-out clears identity + wipes local data + POSTs logout.
  await it('globalHandleSessionInvalidated runs the full silent logout', () => {
    const sb = makeHarness({ initialIdentity: { email: 'deleted@example.com' }, initialCurrentUser: { email: 'deleted@example.com' } });
    sb.window.globalHandleSessionInvalidated();
    assert(sb.window.__userIdentity === null, 'stale __userIdentity cleared');
    // PR-A4: the retired `window.currentUser` mirror is intentionally NOT
    // written (scripts/audit-current-user-mirror bans browser-side writers),
    // so the handler leaves it untouched rather than clearing it.
    assert(sb.window.currentUser && sb.window.currentUser.email === 'deleted@example.com',
      'legacy currentUser mirror intentionally untouched (no writes to retired mirror)');
    assert(sb.__calls.resetOwned === 1, 'TripDialedStorage.resetOwned wiped local user data');
    assert(sb.__calls.appCacheClear === 1, 'AppCache cleared (no cross-user cache leak)');
    assert(sb.__calls.idbDelete === 1, 'IndexedDB GearDataDB delete requested');
    assert(sb.__calls.outboxClear === 1, 'offline outbox wipe requested (queued mutations must not survive sign-out)');
    assert(sb.__calls.logoutFetches.length === 1
      && sb.__calls.logoutFetches[0].method === 'POST'
      && sb.__calls.logoutFetches[0].url === '/api/auth/logout',
      'server logout POSTed (clears the session cookie)');
  });

  // 1b. The outbox wipe is an IndexedDB transaction: the landing navigation
  //     must wait for it, or the transaction aborts and the queue survives to
  //     replay under the next account.
  await it('landing navigation waits for the outbox wipe', async () => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const sb = makeHarness({
      initialIdentity: { email: 'x@example.com' },
      outboxClear: () => gate,
    });
    sb.window.globalHandleSessionInvalidated();
    await new Promise((r) => setTimeout(r, 10));
    assert(sb.__calls.outboxClear === 1, 'outbox clear was requested');
    assert(sb.window.location.href === '', 'navigation is held until the IndexedDB wipe settles');
    release();
    await new Promise((r) => setTimeout(r, 10));
    assert(sb.window.location.href === '/', 'navigation lands after the wipe');
  });

  // 2. Re-entry guard — a second call is a no-op (no double wipe / double nav).
  await it('re-entry: second call is a no-op', () => {
    const sb = makeHarness({ initialIdentity: { email: 'deleted@example.com' } });
    sb.window.globalHandleSessionInvalidated();
    sb.window.globalHandleSessionInvalidated();
    assert(sb.__calls.resetOwned === 1, 'resetOwned ran exactly once');
    assert(sb.__calls.logoutFetches.length === 1, 'logout POST ran exactly once');
  });

  // 3. globalUpdateUserInfo: unauthenticated check + believed identity →
  //    silent sign-out runs.
  await it('globalUpdateUserInfo detects a vanished user (check=false while signed in)', async () => {
    const sb = makeHarness({
      initialIdentity: { email: 'deleted@example.com' },
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ authenticated: false }) }),
    });
    await sb.window.globalUpdateUserInfo();
    assert(sb.window.__userIdentity === null,
      'unauthenticated check while signed in clears the identity (silent sign-out ran)');
    assert(sb.__calls.resetOwned === 1,
      'local user data wiped for the deleted account (got ' + sb.__calls.resetOwned + ')');
    assert(sb.__calls.logoutFetches.length === 1, 'server logout POSTed');
  });

  // 4. Anonymous boot: unauthenticated check + NO identity → no sign-out.
  await it('anonymous boot does NOT sign out on an unauthenticated check', async () => {
    const sb = makeHarness({
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ authenticated: false }) }),
    });
    await sb.window.globalUpdateUserInfo();
    assert(sb.__calls.resetOwned === 0,
      'anonymous check=false is the normal signed-out state — no sign-out');
    assert(sb.__calls.logoutFetches.length === 0, 'no server logout for an anonymous visitor');
  });

  // 5. PR-A4: the retired window.currentUser mirror is never consulted —
  //    seeding it WITHOUT a canonical __userIdentity must NOT sign out
  //    (identity comes exclusively from window.__userIdentity).
  await it('retired window.currentUser mirror is NOT consulted for sign-out', async () => {
    const sb = makeHarness({
      initialCurrentUser: { email: 'deleted@example.com' },
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ authenticated: false }) }),
    });
    await sb.window.globalUpdateUserInfo();
    assert(sb.__calls.resetOwned === 0,
      'mirror-only "identity" does not trigger the silent sign-out (PR-A4)');
    assert(sb.__calls.logoutFetches.length === 0, 'no server logout from a mirror-only seed');
  });

  // 6. The unauthenticated check handler surfaces through window for the
  //    transport hook (js/api.service.mjs) to call.
  await it('window.globalHandleSessionInvalidated is exposed for the 401 transport hook', () => {
    const sb = makeHarness({ initialIdentity: { email: 'x@example.com' } });
    assert(typeof sb.window.globalHandleSessionInvalidated === 'function',
      'handler exposed on window.globalHandleSessionInvalidated');
  });

  // 7. API-key persistence fix: a cold boot where the boot-time status fetch
  //    302'd before auth resolved leaves __apiKeyStatus = {} for the whole
  //    session. The authenticated check must REFILL the status cache even
  //    when the dev flag is unchanged, so saved keys read as "Configured"
  //    after a reload instead of "Missing".
  await it('authenticated check refills the EMPTY api-key status cache (persistence fix)', async () => {
    const sb = makeHarness({
      apiKeyStatus: {},
      apiKeysIsDev: false,
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({
        authenticated: true,
        user: { displayName: 'Ada', username: 'ada', email: 'ada@example.com', isDeveloper: false },
      }) }),
    });
    await sb.window.globalUpdateUserInfo();
    assert(sb.__calls.apiKeyStatusRefills === 1,
      'empty __apiKeyStatus triggers exactly one status refill (got ' + sb.__calls.apiKeyStatusRefills + ')');
    assert(sb.window.__userIdentity && sb.window.__userIdentity.email === 'ada@example.com',
      'identity hydrated from the authenticated check');
  });

  // 8. The refill must NOT fire when the status cache is already populated
  //    and the dev flag is unchanged (preserves the dev→non-dev boundary
  //    behaviour — no redundant round-trips on every /api/auth/check).
  await it('populated status cache with unchanged dev flag does NOT refill', async () => {
    const sb = makeHarness({
      apiKeyStatus: { nasa: { configured: true } },
      apiKeysIsDev: false,
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({
        authenticated: true,
        user: { displayName: 'Ada', username: 'ada', email: 'ada@example.com', isDeveloper: false },
      }) }),
    });
    await sb.window.globalUpdateUserInfo();
    assert(sb.__calls.apiKeyStatusRefills === 0,
      'no refill when the status cache is already populated (got ' + sb.__calls.apiKeyStatusRefills + ')');
  });

  // 9. Dev-flag boundary is preserved: non-dev → dev flips still refill even
  //    with a populated cache (existing dev-cache freshness contract).
  await it('dev-flag boundary still triggers a refill with a populated cache', async () => {
    const sb = makeHarness({
      apiKeyStatus: { nasa: { configured: true } },
      apiKeysIsDev: false,
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({
        authenticated: true,
        user: { displayName: 'Ada', username: 'ada', email: 'ada@example.com', isDeveloper: true },
      }) }),
    });
    await sb.window.globalUpdateUserInfo();
    assert(sb.__calls.apiKeyStatusRefills === 1,
      'dev-flag flip refills despite a populated cache (got ' + sb.__calls.apiKeyStatusRefills + ')');
  });

  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  if (failed > 0) process.exit(1);
})();
