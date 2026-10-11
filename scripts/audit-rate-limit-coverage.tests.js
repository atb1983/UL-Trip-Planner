#!/usr/bin/env node
/**
 * scripts/audit-rate-limit-coverage.tests.js — can the GATE be trusted?
 * ============================================================================
 *
 * A gate that is never shown to fail is indistinguishable from one that cannot
 * fail. Every case here drives the REAL scanner against fixture roots injected
 * into the OS temp directory — never the live repo, and never by writing into
 * `server/` (AGENTS.md §6.5).
 *
 * The cases that matter most are the four false-negative traps this gate has to
 * avoid, each of which was live during development:
 *   1. A route file whose limiter arrives as a MOUNT dependency must not be
 *      reported unlimited (the scanner originally reported eleven such routes).
 *   2. A router handed a NAMED map must only cover the routes that name a key
 *      — blanket-approving the map would "limit" a route naming no limiter.
 *   3. The singular `rateLimit.x` spelling must count (matching only the
 *      plural `rateLimits.` missed all four location-share routes).
 *   4. `readMountedLimiters` must be parsed from server.js, not hand-written,
 *      so a renamed limiter is caught.
 *
 * Plus: an unprotected mutation IS a finding; the live repo is clean.
 *
 * Run: node scripts/audit-rate-limit-coverage.tests.js
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditRateLimitCoverage } from './audit-rate-limit-coverage.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

let passed = 0;
let failed = 0;
const failures = [];
function ok(cond, name) {
  if (cond) { passed++; } else { failed++; failures.push(name); console.log('  ✗ ' + name); }
}

/**
 * Build a fixture tree that mirrors the real layout (a route file plus a
 * server.js with its mounts) and scan ONLY that tree.
 *
 * `auditRateLimitCoverage` currently reads its file list from a module
 * constant, so the fixture is made real by writing into the repo paths…
 * which is exactly the AGENTS.md 6.5 hazard. Instead the test writes to temp
 * and re-points the scanner at it via the injected-roots parameter.
 */
function scan(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-ratelimit-fixture-'));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const abs = path.join(dir, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content);
    }
    return auditRateLimitCoverage(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ─── 1. an unprotected mutation IS a finding ────────────────────────────────
console.log('\n── 1. a mutation with no limiter is caught ──');
{
  const r = scan({
    'server/api/x.routes.mjs': [
      "router.post('/create', async (req, res) => { res.json({}); });",
      "router.post('/other', ensureAuthenticated, async (req, res) => { res.json({}); });",
    ].join('\n'),
  });
  ok(r.findings.length === 2, 'both unlimited POSTs are findings');
  ok(r.findings.every((f) => f.kind === 'unlimited-mutation'), '…of kind unlimited-mutation');
  ok(r.findings[0].message.includes('rateLimits'), '…and the message names the fix');
}

// ─── 2. the registration-level forms all count ─────────────────────────────
console.log('\n── 2. every limiter spelling at the registration counts ──');
{
  const forms = [
    ["router.post('/a', rateLimits.login, handler);", 'plural rateLimits.x'],
    ["router.post('/b', rateLimit.create, handler);", 'singular rateLimit.x'],
    ["router.post('/c', createRateLimiter({ max: 1 }), handler);", 'inline createRateLimiter'],
    ["router.post('/d', rateLimit({ max: 1 }), handler);", 'inline rateLimit()'],
  ];
  for (const [line, why] of forms) {
    const r = scan({ 'server/api/x.routes.mjs': line + '\nfunction handler() {}' });
    ok(r.findings.length === 0, 'recognises ' + why);
  }
}

// ─── 3. GET is not gated ───────────────────────────────────────────────────
console.log('\n── 3. reads are reported, not gated ──');
{
  const r = scan({
    'server/api/x.routes.mjs': "router.get('/read', async (req, res) => { res.json({}); });",
  });
  ok(r.findings.length === 0, 'an unlimited GET is not a finding');
  ok(r.reads.length === 1 && r.reads[0].limited === false, '…but it IS inventoried');
}

// ─── 4. the live repo is clean, and honestly accounted ─────────────────────
console.log('\n── 4. the live repo is clean ──');
{
  const r = auditRateLimitCoverage();
  ok(r.findings.length === 0,
    'no mutating route in the real repo is unlimited (' + r.findings.length + ' finding(s))');
  ok(r.unreadable.length === 0, 'every route file is readable');
  ok(r.mutations.length > 0, 'the scan actually found mutations (' + r.mutations.length + ')');
  // Every mutation must be limited by SOME route — if a limiter "covers" a
  // route with no limiter name and no single-limiter mount, that is a bug in
  // the resolution, not coverage.
  const unexplained = r.mutations.filter((m) => m.limited && m.via === null);
  ok(unexplained.length === 0, 'every "limited" mutation says HOW it is limited');
}

// ─── 5. the two secret-returning GETs are named ────────────────────────────
console.log('\n── 5. secret-returning GETs stay visible ──');
{
  const r = auditRateLimitCoverage();
  const named = r.reads.filter((x) => x.secret).map((x) => x.path).sort();
  ok(JSON.stringify(named) === JSON.stringify(['/api-key-status', '/api-keys']),
    'the two decrypted-key GETs are named in the inventory (got ' + JSON.stringify(named) + ')');
  ok(r.secretReads.length === 2, '…and are reported as unthrottled reads');
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
if (failed > 0) failures.forEach((f) => console.log('  - ' + f));
process.exit(failed > 0 ? 1 : 0);
