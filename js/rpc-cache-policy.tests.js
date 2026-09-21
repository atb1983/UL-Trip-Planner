/**
 * js/rpc-cache-policy.tests.js — the client cache-policy contract.
 * =================================================================
 * The policy table (`js/rpc-cache-policy.mjs`) is what decides which RPC reads
 * may be stored and served offline. It is consulted by BOTH cache paths —
 * `cachedRpc` (the TTL wrapper) and `API.rpc` (the raw path the rest of the app
 * uses, wired 2026-09) — so a wrong entry either loses offline data or, far
 * worse, lets a FAILED MUTATION resolve from the cache and look successful.
 *
 * This suite therefore does not just check the table's shape; it cross-checks it
 * against the SERVER allowlist (`server/rpc-schemas.js`), which is the only
 * source of truth for method names. A new read-shaped method there fails this
 * suite until someone declares it here or records why it must not be cached —
 * that is the review gate that keeps "absent = never cached" from quietly
 * starving a new surface (or, with a careless edit, from trusting a write).
 *
 * Run: node js/rpc-cache-policy.tests.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let pass = 0;
let fail = 0;
const failures = [];
function assert(cond, msg) {
  if (cond) { pass++; return; }
  fail++;
  failures.push(msg);
}

// ── The server allowlist: the keys of `rpcSchemas` (shorthand object). ──
function serverAllowlist() {
  const src = read('server/rpc-schemas.js');
  const start = src.indexOf('const rpcSchemas = {');
  assert(start !== -1, 'server/rpc-schemas.js still declares `const rpcSchemas = {`');
  const inner = src.slice(start, src.indexOf('\n};', start));
  return inner.split('\n')
    .map((l) => l.replace(/\/\/.*$/, '').trim())
    .filter((l) => /^[A-Za-z_][A-Za-z0-9_]*,$/.test(l))
    .map((l) => l.slice(0, -1));
}

const ALLOWLIST = serverAllowlist();
const allowSet = new Set(ALLOWLIST);

// The verbs that make a method a MUTATION (or a render side effect). A declared
// method whose name starts with one of these is a finding, not a policy choice.
const WRITE_VERBS = [
  'save', 'add', 'delete', 'update', 'import', 'set', 'reset', 'copy', 'duplicate',
  'toggle', 'reorder', 'seed', 'bulk', 'edit', 'remove', 'create', 'clear', 'sync',
  'replace', 'rename', 'move', 'upload', 'submit', 'mark', 'lock', 'unlock', 'global',
  'show', 'open', 'generate', 'render', 'apply', 'start', 'stop', 'invalidate'
];
// The verbs that make a method a READ. Every allowlist method starting with one
// of these must be either declared cacheable or explicitly excluded below.
const READ_VERBS = ['get', 'list', 'has', 'find', 'search', 'validate', 'reverse'];

// `require()` of an ESM file is supported on this repo's Node floor
// (>=22.12, so `require(esm)` is on) and is the pattern other seams already use
// (see js/components/map-leaflet/overlays.tests.js). The explicit relative path
// is deliberate: a rename fails loudly instead of silently testing a stale copy.
const policy = require('./rpc-cache-policy.mjs');
const declared = policy.CACHE_POLICIES;
const notCacheable = policy.NOT_CACHEABLE;

// ── 1. The table and the allowlist agree about what exists ──────────────
const ghosts = Object.keys(declared).filter((m) => !allowSet.has(m));
assert(ghosts.length === 0,
  'every declared method exists in the server allowlist (typos would cache nothing): ' + ghosts.join(', '));

const ghostExclusions = Object.keys(notCacheable).filter((m) => !allowSet.has(m));
assert(ghostExclusions.length === 0,
  'every exclusion names a real allowlist method: ' + ghostExclusions.join(', '));

// ── 2. No declared method is a mutation ─────────────────────────────────
const writes = Object.keys(declared).filter((m) => WRITE_VERBS.some((v) => m.toLowerCase().startsWith(v)));
assert(writes.length === 0,
  'a mutation must NEVER be declared cacheable (a failed write would resolve from cache and look'
  + ' successful): ' + writes.join(', '));

// ── 3. Every read-shaped method is reviewed (declared or excluded) ──────
const readShaped = ALLOWLIST.filter((m) => READ_VERBS.some((v) => m.toLowerCase().startsWith(v)));
const unreviewed = readShaped.filter((m) => !declared[m] && !notCacheable[m]);
assert(unreviewed.length === 0,
  'every read-shaped allowlist method is either declared in CACHE_POLICIES or excluded with a reason'
  + ' in NOT_CACHEABLE — new reads must be reviewed: ' + unreviewed.join(', '));

// ── 4. An exclusion is a decision, not a parking spot ───────────────────
const emptyReasons = Object.entries(notCacheable).filter(([, why]) => typeof why !== 'string' || why.trim().length < 20);
assert(emptyReasons.length === 0,
  'every exclusion states WHY in a sentence a reviewer can weigh: ' + emptyReasons.map(([m]) => m).join(', '));
const bothPlaces = Object.keys(declared).filter((m) => notCacheable[m]);
assert(bothPlaces.length === 0,
  'a method is either declared or excluded, never both: ' + bothPlaces.join(', '));

// ── 5. Every declaration is complete and coherent ───────────────────────
const badEntries = [];
for (const [m, p] of Object.entries(declared)) {
  const problems = [];
  if (!p || typeof p !== 'object') problems.push('not an object');
  else {
    if (typeof p.ttl !== 'number' || p.ttl <= 0) problems.push('ttl must be a positive number');
    if (typeof p.private !== 'boolean') problems.push('`private` must be explicit');
    if (p.private === true && p.scope !== 'user') problems.push("a private method must declare scope: 'user'");
    if (p.private === false && p.scope) problems.push('a public method must not declare a user scope');
    if (p.owner !== 'user' && p.owner !== 'public' && p.owner !== 'shared') problems.push('owner must be user|public|shared');
    if (typeof p.invalidation !== 'string' || !p.invalidation) problems.push('invalidation must be declared');
  }
  if (problems.length) badEntries.push(m + ': ' + problems.join('; '));
}
assert(badEntries.length === 0, 'every policy entry is complete: ' + badEntries.join(' | '));

// The user's own rows must be user-scoped — that is what keeps a user switch or
// sign-out from serving one account's data to another.
const userOwned = ['getTripDraft', 'getCrewMembers', 'getGearItems', 'listPois', 'getUserLogicRules', 'getFavoritePlaces'];
const unscopedUserData = userOwned.filter((m) => !(declared[m] && declared[m].private === true && declared[m].scope === 'user'));
assert(unscopedUserData.length === 0,
  'user-owned reads are declared private + scope:user: ' + unscopedUserData.join(', '));

// ── 6. The helpers are fail-closed ──────────────────────────────────────
assert(policy.isCacheableRead('getCrewMembers') === true, 'a declared read is cacheable');
assert(policy.isCacheableRead('saveCrewMember') === false, 'a declared-less write is not');
assert(policy.isCacheableRead('definitelyNotAMethod') === false, 'an unknown method is not cacheable');
assert(policy.policyFor('') === null && policy.policyFor(null) === null && policy.policyFor(42) === null,
  'policyFor is fail-closed for empty/non-string input');
assert(policy.requiresUserScope('getCrewMembers') === true && policy.requiresUserScope('getCurrentWeather') === false,
  'requiresUserScope answers per declaration');
assert(policy.ttlFor('getAirPollution') === 1800 && policy.ttlFor('nope') === null,
  'ttlFor returns the declared TTL, else null');
const copy = policy.getCachePolicies();
if (copy.getCrewMembers) copy.getCrewMembers.ttl = 1;
assert(!!copy.getCrewMembers && policy.CACHE_POLICIES.getCrewMembers.ttl === 21600,
  'getCachePolicies hands out a copy — tooling cannot mutate the live table');

// ── 7. ONE table, both cache paths (structural pin) ─────────────────────
// The regression this whole change fixed: `cachedRpc` had the policy and
// `API.rpc` did not, so the ~10 surfaces that used the wrapper cached offline
// and everything else threw. Both must read THIS module.
const cachedRpcSrc = read('js/cached-rpc.mjs');
assert(/from '\.\/rpc-cache-policy\.mjs'/.test(cachedRpcSrc),
  'cached-rpc.mjs imports the shared policy table (no second copy)');
assert(!/var METHOD_POLICIES = \{/.test(cachedRpcSrc),
  'cached-rpc.mjs no longer declares its own policy table');
const apiSrc = read('js/api.service.mjs');
assert(/from '\.\/rpc-cache-policy\.mjs'/.test(apiSrc),
  "api.service.mjs imports the same table for API.rpc's offline cache-through");
assert(/_offlineCachePut\(method, args, data\.result\)/.test(apiSrc),
  'a successful API.rpc read is stored (that is what makes the NEXT session work offline)');
assert(/_offlineCacheRead\(method, args\)/.test(apiSrc),
  'a failed API.rpc read may answer from the store');

// ── 8. An OFFLINE boot scopes the store from its own identity snapshot ──
// The regression this closes: the snapshot hydrated `__userIdentity` while
// offline but never scoped the cache, so every private read was refused by the
// policy gate and the app booted with the shell up and every card EMPTY
// (measured on the built app with the network cut: `isUserScoped()` false, 0
// entries served). `scopeToUser` is memory-only, so a scope that survives a
// reload can only have come from the app's own offline path.
const modalsSrc = read('src/controllers/ModalsController.html');
const failIdx = modalsSrc.indexOf("console.error('Failed to fetch user info:'");
assert(failIdx !== -1, 'the auth-check failure path (offline boot) still exists');
const offlineBlock = failIdx === -1 ? '' : modalsSrc.slice(failIdx, failIdx + 6000);
assert(/AppCache\.scopeToUser\(snap\.email/.test(offlineBlock),
  'the offline identity snapshot SCOPES the RPC cache — without it a private read is never stored or served');
assert(/td_identity_snapshot/.test(offlineBlock),
  'the offline scope is derived from the identity snapshot, never a literal identity');

console.log(`\nrpc cache policy: ${pass} passed, ${fail} failed`);
for (const f of failures) console.log('  ✗ ' + f);
process.exitCode = fail ? 1 : 0;
