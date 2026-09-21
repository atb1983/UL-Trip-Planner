/**
 * Unit tests for `js/api-endpoint-policy.mjs` — THE offline policy registry for
 * the app's non-RPC `/api/*` endpoints.
 *
 * Three things are pinned here:
 *
 *   1. THE TABLE'S SHAPE — every declaration names an owner and an offline
 *      fallback, `cache` always carries a positive TTL and a per-user scope,
 *      `silent`/`live` never store anything, and every exclusion in
 *      `NOT_OFFLINE_SAFE` says WHY in a real sentence. This is the review gate
 *      that keeps the table from becoming a parking lot.
 *
 *   2. THE RESOLUTION HELPERS — `endpointPathname` / `endpointPolicyFor` /
 *      `isDeclaredTarget` / `isOfflineCacheable` / `requiresUserScope` /
 *      `ttlForEndpoint`, including the fail-closed default for an undeclared
 *      path and the query-string rule (the policy keys on the ENDPOINT, the
 *      store keys on the full target).
 *
 *   3. THE CALL-SITE CROSS-CHECK — every `fetch('…/api/…')` call site in the
 *      app is walked and must be declared. A new endpoint-shaped request fails
 *      this suite until someone decides what it does offline, which is what
 *      makes "absent = fail-closed" a reviewed decision instead of an oversight.
 *      Same enforcement idea as `js/rpc-cache-policy.tests.js` cross-checking the
 *      server allowlist.
 *
 * Run with:  node js/api-endpoint-policy.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const policyUrl = 'file://' + path.join(__dirname, 'api-endpoint-policy.mjs');

class SimpleTester {
  constructor() {
    this.passed = 0;
    this.failed = 0;
    this.failures = [];
  }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed;
      this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) this.passed++;
    else {
      this.failed++;
      this.failures.push(msg);
      console.log(`  ✗ ${msg}`);
    }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

// ── Source walking for the call-site cross-check ─────────────────────────
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'public', 'fixtures', '.freebuff', 'coverage']);

function walk(dir, out) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(rel, out);
    else if (/\.(mjs|js|html)$/.test(entry.name)) out.push(rel);
  }
  return out;
}

/**
 * Every `/api/...` literal that appears inside a `fetch(...)` call, with the
 * file it came from. Deliberately textual: the point is to catch a request the
 * app makes, however it is spelled, so an unterminated template literal or a
 * concatenation still shows up.
 */
function collectFetchTargets() {
  const files = [].concat(walk('js', []), walk('src', []), walk('Utils', []));
  const hits = [];
  for (const rel of files) {
    if (/\.tests\.(js|mjs)$/.test(rel)) continue;
    if (rel === path.join('js', 'api-endpoint-policy.mjs')) continue;
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const re = /fetch\s*\(/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      // The argument window is generous on purpose: a fetch call that builds its
      // URL from a template literal or a concatenation keeps its `/api/...`
      // literal within a line or two.
      const window = src.slice(m.index, m.index + 400);
      // The trailing TERMINATOR is required (and not captured): a path that runs
      // to the very end of the window was cut off by the window, not by the
      // source — without this, a truncated tail inside a trailing comment reads
      // as a second, undeclared endpoint (`…/api/auth` from `// /api/auth/check
      // is best-effort`).
      const inner = [];
      const pathRe = /\/api\/([A-Za-z0-9/_.-]*)[^A-Za-z0-9/_.-]/g;
      let pm;
      while ((pm = pathRe.exec(window)) !== null) inner.push('/api/' + pm[1]);
      if (!inner.length) continue;
      const line = src.slice(0, m.index).split('\n').length;
      for (const p of inner) {
        // Trim a trailing slash (an endpoint root) so the lookup key is stable.
        const clean = p.length > '/api/'.length && p.endsWith('/') ? p.slice(0, -1) : p;
        hits.push({ file: rel, line, path: clean });
      }
    }
  }
  return hits;
}

/** Paths that are not endpoint-shaped reads and are gated by another surface. */
const GATED_ELSEWHERE = {
  '/api/rpc': 'the RPC transport — its methods are declared in js/rpc-cache-policy.mjs'
};

async function runTests() {
  const tester = new SimpleTester();
  const P = await import(policyUrl);

  await tester.group('the table — every declaration is complete and internally consistent', (t) => {
    const behaviours = Object.keys(P.OFFLINE_BEHAVIOURS).map((k) => P.OFFLINE_BEHAVIOURS[k]);
    t.assert(behaviours.length === 3
      && behaviours.indexOf('cache') >= 0 && behaviours.indexOf('silent') >= 0 && behaviours.indexOf('live') >= 0,
      'the three offline behaviours are declared (cache / silent / live)');

    const keys = Object.keys(P.ENDPOINT_POLICIES);
    t.assert(keys.length >= 6, 'the boot endpoints are declared (got ' + keys.length + ')');
    for (const k of keys) {
      const p = P.ENDPOINT_POLICIES[k];
      t.assert(k.indexOf('/api/') === 0, k + ' is an /api/ path');
      t.assert(P.endpointPathname(k) === k, k + ' is a bare pathname (no query/fragment in the key)');
      t.assert(p.kind === 'read', k + ' declares kind: read (the helper is GET-only by construction)');
      t.assert(behaviours.indexOf(p.offline) >= 0, k + ' declares a known offline behaviour');
      t.assert(typeof p.ttl === 'number' && p.ttl >= 0, k + ' declares a numeric ttl');
      t.assert(typeof p.owner === 'string' && p.owner.length > 8, k + ' names the surface that reads it');
      t.assert(typeof p.offlineFallback === 'string' && p.offlineFallback.length > 8,
        k + ' states what answers when it cannot');
      t.assert(typeof p.invalidation === 'string' && p.invalidation.length > 0,
        k + ' names the mutation that should purge it');

      if (p.offline === 'cache') {
        t.assert(p.ttl > 0, k + ' (cache) carries a positive TTL — a 0 would mean "never"');
        t.assert(p.private === true && p.scope === 'user',
          k + ' (cache) is per-user scoped: a stored response is user data');
      } else {
        t.assert(p.ttl === 0, k + ' (' + p.offline + ') stores nothing, so its ttl must be 0');
        t.assert(p.offline === 'live' || p.scope === 'user' || p.private === false,
          k + ' (silent) is either private+scoped or explicitly public');
      }
    }
  });

  await tester.group('NOT_OFFLINE_SAFE — every exclusion carries a reason (the review gate)', (t) => {
    const keys = Object.keys(P.NOT_OFFLINE_SAFE);
    t.assert(keys.length >= 8, 'the write/dynamic calls are listed (got ' + keys.length + ')');
    for (const k of keys) {
      const reason = P.NOT_OFFLINE_SAFE[k];
      t.assert(k.indexOf('/api/') === 0, k + ' is an /api/ path');
      t.assert(typeof reason === 'string' && reason.length >= 25,
        k + ' states why it is not answerable offline (got ' + JSON.stringify(reason) + ')');
      t.assert(!Object.prototype.hasOwnProperty.call(P.ENDPOINT_POLICIES, k),
        k + ' is not declared in BOTH tables');
    }
    // The named boot reads must be DECLARED, not excluded — they are the whole
    // point of this registry (user request 2026-09).
    const mustBeDeclared = ['/api/auth/check', '/api/auth/csrf', '/api/auth/preferences',
      '/api/auth/api-key-status', '/api/health', '/api/user/profile-stats'];
    for (const p of mustBeDeclared) {
      t.assert(!!P.endpointPolicyFor(p), p + ' is declared in ENDPOINT_POLICIES');
    }
    // The offline gate's own probe must never be short-circuited.
    t.assert(P.endpointPolicyFor('/api/health/live').offline === 'live',
      '/api/health/live is declared live: gating it would make the offline gate unable to prove anything');
  });

  await tester.group('resolution helpers — pathname, policy lookup, fail-closed default', (t) => {
    t.assert(P.endpointPathname('/api/health') === '/api/health', 'a bare path resolves to itself');
    t.assert(P.endpointPathname('/api/auth/preferences?x=1#y') === '/api/auth/preferences',
      'a query and a fragment are stripped from the POLICY key');

    t.assert(P.endpointPolicyFor('/api/auth/preferences?plugin_x=true').ttl === 21600,
      'a policy is found from a target that carries a query');
    t.assert(P.endpointPolicyFor('https://tripdialed.app/api/health') !== null,
      'an absolute same-origin URL resolves to its pathname');
    t.assert(P.endpointPolicyFor('/api/not-declared') === null, 'an undeclared path has no policy');
    t.assert(P.endpointPolicyFor('') === null && P.endpointPolicyFor(null) === null,
      'an empty/non-string target has no policy');

    t.assert(P.isDeclaredTarget('/api/health') === true, 'a declared read is a known target');
    t.assert(P.isDeclaredTarget('/api/feedback') === true, 'an explicit exclusion is a known target');
    t.assert(P.isDeclaredTarget('/api/nope') === false, 'an unknown path is not');

    t.assert(P.isOfflineCacheable('/api/auth/preferences') === true, 'a `cache` endpoint is offline cacheable');
    t.assert(P.isOfflineCacheable('/api/auth/check') === false, 'a `silent` endpoint is NOT');
    t.assert(P.isOfflineCacheable('/api/health/live') === false, 'a `live` probe is NOT');
    t.assert(P.isOfflineCacheable('/api/nope') === false, 'undeclared is never cacheable');

    t.assert(P.requiresUserScope('/api/auth/preferences') === true, 'a cached user endpoint requires a scope');
    t.assert(P.requiresUserScope('/api/health') === false, 'a public endpoint does not');
    t.assert(P.ttlForEndpoint('/api/auth/api-key-status') === 21600, 'ttl resolves for a cache endpoint');
    t.assert(P.ttlForEndpoint('/api/auth/check') === null, 'and is null for one that stores nothing');

    // A copy, so tooling cannot mutate the live table.
    const copy = P.getEndpointPolicies();
    copy['/api/health'].ttl = 99999;
    t.assert(P.ENDPOINT_POLICIES['/api/health'].ttl === 0, 'getEndpointPolicies returns a copy');
    const excl = P.getNotOfflineSafe();
    excl['/api/feedback'] = 'changed';
    t.assert(P.NOT_OFFLINE_SAFE['/api/feedback'] !== 'changed', 'getNotOfflineSafe returns a copy');
  });

  await tester.group('call-site cross-check — every fetch(\'/api/…\') is a decided endpoint', (t) => {
    const hits = collectFetchTargets();
    t.assert(hits.length > 10, 'the walker found the app\'s endpoint call sites (got ' + hits.length + ')');
    const undeclared = [];
    const seen = new Set();
    for (const h of hits) {
      if (P.isDeclaredTarget(h.path)) continue;
      if (GATED_ELSEWHERE[h.path]) continue;
      const key = h.file + ':' + h.line + ' ' + h.path;
      if (seen.has(key)) continue;
      seen.add(key);
      undeclared.push(key);
    }
    t.assert(undeclared.length === 0,
      'every /api/ fetch target is declared or explicitly excluded — undeclared: '
      + undeclared.join(', '));

    // And the reverse: a declared path must actually be IN use, so the table
    // cannot drift into a description of endpoints that no longer exist.
    const used = new Set(hits.map((h) => h.path));
    for (const k of Object.keys(P.ENDPOINT_POLICIES)) {
      t.assert(used.has(k), k + ' is declared AND has a live call site');
    }
    for (const k of Object.keys(P.NOT_OFFLINE_SAFE)) {
      t.assert(used.has(k), k + ' is excluded AND has a live call site');
    }
  });

  // The helper's own offline behaviour lives in js/api.service.tests.js, beside
  // the fake-window harness the RPC cache-through tests already use.
  t_note();

  const ok = tester.report();
  process.exit(ok ? 0 : 1);
}

function t_note() {
  console.log('\n(apiGet behaviour — the silent/cache/live contract — is pinned in js/api.service.tests.js)');
}

runTests().catch((err) => {
  console.error('api-endpoint-policy.tests crashed:', err && err.stack || err);
  process.exit(1);
});
