/**
 * src/onboarding/Onboarding_Handler.tests.js — gate regression suite for the
 * boot-phase welcome decision (user request 2026-08: the MongoDB
 * `user.preferences.has_seen_welcome_message` flag is the authoritative
 * "welcome shown" signal; the gear-data proxy is gone).
 *
 * Covers `handleFirstRun()`:
 *   (a) fresh account (no server flag, no local keys, signed in once) → wizard
 *   (b) server preference `has_seen_welcome_message: 'true'` (string) → skip
 *   (c) server preference `has_seen_welcome_message: true` (boolean) → skip
 *   (d) legacy localStorage per-email key fallback (pre-server-flag accounts) → skip
 *   (e) no sign-in record → skip (defensive)
 *   (f) preferences fetch failure degrades to the local gates (fresh still shows)
 *
 * Run with:    node src/onboarding/Onboarding_Handler.tests.js
 *              npm test  (auto-discovered by run-all-tests.mjs)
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

const HANDLER_HTML = path.join(__dirname, 'Onboarding_Handler.html');
const html = fs.readFileSync(HANDLER_HTML, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const scriptMatch = html.match(/<script[^>]*>([\s\S]*?)<\/script>/);
if (!scriptMatch) { console.error('FATAL: no script block found in Onboarding_Handler.html'); process.exit(2); }
const scriptBody = scriptMatch[1];

// ─── Sandbox ──────────────────────────────────────────────────────────
function makeSandbox({ preferences, prefsFetchFails = false, flatSeen, perEmailSeen, signedInOnce, identityEmail, isDeveloper }) {
  const storage = {};
  if (flatSeen !== undefined) storage['has_seen_welcome_message'] = String(flatSeen);
  if (perEmailSeen !== undefined) storage[perEmailSeen.key] = String(perEmailSeen.value);
  if (signedInOnce !== undefined) storage['td_signed_in_once'] = String(signedInOnce);

  const localStorageStub = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; },
    clear: () => { for (const k of Object.keys(storage)) delete storage[k]; },
    key: () => null,
    get length() { return Object.keys(storage).length; },
    _all() { return { ...storage }; },
  };

  let wizardCalls = 0;
  const logLines = [];

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    globalThis: {},
    window: {},
    document: { getElementById: () => null, querySelectorAll: () => [] },
    localStorage: localStorageStub,
    sessionStorage: localStorageStub,
    setTimeout: () => 0,
    clearTimeout: () => {},
    Promise,
    Date,
    JSON,
    String,
    Math,
    Object,
    Array,
    Error,
    RegExp,
    fetch: async (url) => {
      if (String(url).includes('/api/auth/preferences')) {
        if (prefsFetchFails) throw new Error('network down');
        return {
          ok: true,
          json: async () => ({ preferences: preferences || {} }),
        };
      }
      return { ok: false, json: async () => ({}) };
    },
  };
  sandbox.globalThis = sandbox;

  Object.defineProperty(sandbox.window, '__userIdentity', {
    get: () => {
      const base = identityEmail ? { email: identityEmail } : {};
      if (isDeveloper) base.isDeveloper = true;
      return (identityEmail || isDeveloper) ? base : undefined;
    },
    configurable: true,
  });
  sandbox.window.globalIsUserDeveloper = () => !!isDeveloper;
  sandbox.window.getWelcomeSeenKey = () => perEmailSeen ? perEmailSeen.key : ('has_seen_welcome_message_' + (identityEmail || '').replace(/[^a-zA-Z0-9@._-]/g, '_'));
  sandbox.window.globalUpdateUserInfo = async () => {};
  sandbox.window.globalHideLoader = () => {};
  sandbox.window.globalUpdateLoader = () => {};
  sandbox.window.showImportSampleDataDialog = () => { wizardCalls++; };
  sandbox.window.isWelcomeActive = undefined;
  sandbox.window.GearDataImporter = undefined;
  sandbox.window._globalLoaderState = undefined;
  sandbox.globalThis._Logger = { info: (m) => logLines.push(String(m)), warn: () => {}, debug: () => {} };

  return { sandbox, wizardCalls: () => wizardCalls, storage, logLines };
}

async function runHandleFirstRun(sandbox) {
  const bridge = '\n;globalThis.handleFirstRun = handleFirstRun;';
  vm.createContext(sandbox);
  vm.runInContext(scriptBody + bridge, sandbox, { filename: 'Onboarding_Handler.html' });
  await sandbox.handleFirstRun();
}

async function runTests() {
  const tester = new SimpleTester();

  await tester.group('handleFirstRun — MongoDB preference gate (user request 2026-08)', async (t) => {
    // (a) fresh account → wizard
    let env = makeSandbox({ preferences: {}, signedInOnce: true });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 1, 'fresh account (no server flag, no local keys) → welcome wizard shown');

    // (b) server string flag → skip
    env = makeSandbox({ preferences: { has_seen_welcome_message: 'true' }, signedInOnce: true });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'server preference "true" (string) → wizard skipped');

    // (c) server boolean flag → skip
    env = makeSandbox({ preferences: { has_seen_welcome_message: true }, signedInOnce: true });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'server preference true (boolean) → wizard skipped');

    // (d) legacy per-email localStorage fallback (no server flag) → skip
    env = makeSandbox({
      preferences: {},
      signedInOnce: true,
      perEmailSeen: { key: 'has_seen_welcome_message_legacy@example.com', value: 'true' },
      identityEmail: 'legacy@example.com',
    });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'legacy per-email localStorage key (pre-server-flag account) → wizard skipped (fallback kept)');

    // (e) no sign-in record → skip (defensive)
    env = makeSandbox({ preferences: {}, signedInOnce: false, identityEmail: undefined });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'no sign-in record + no identity → wizard skipped (defensive gate)');

    // (f) preferences fetch failure → local gates decide (fresh still shows)
    env = makeSandbox({ preferences: {}, signedInOnce: true, prefsFetchFails: true });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 1, 'preferences fetch failure degrades to local gates → fresh account still gets the wizard');

    // (g) preferences fetch failure + legacy flat key → skip (safe degradation)
    env = makeSandbox({ preferences: {}, signedInOnce: true, prefsFetchFails: true, flatSeen: 'true' });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'preferences fetch failure + legacy flat key present → wizard skipped (never re-nags)');
  });

  // USER REQUEST (2026-08): brand-new users get a default home location
  // (London) seeded at first-run so they never have to set one.
  await tester.group('handleFirstRun — default home location seed (user request 2026-08)', async (t) => {
    // Fresh account → wizard shown AND London seeded (canonical + legacy keys).
    let env = makeSandbox({ preferences: {}, signedInOnce: true });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 1, 'fresh account → wizard shown (seed is additive)');
    const coords = JSON.parse(env.storage['user_location_coords'] || 'null');
    t.assert(coords && coords.lat === 51.5074 && coords.lon === -0.1278, 'fresh account → user_location_coords seeded to London (51.5074, -0.1278)');
    t.assert(env.storage['user_location_name'] === 'London', 'fresh account → user_location_name seeded to London');
    const legacy = JSON.parse(env.storage['td_home_location'] || 'null');
    t.assert(legacy && legacy.name === 'London' && legacy.lat === 51.5074 && legacy.lon === -0.1278, 'fresh account → legacy td_home_location seeded (backward-compat readers)');

    // Location already set (canonical key) → NOT overwritten.
    env = makeSandbox({ preferences: {}, signedInOnce: true });
    env.storage['user_location_coords'] = JSON.stringify({ lat: 40.4168, lon: -3.7038 });
    env.storage['user_location_name'] = 'Madrid';
    await runHandleFirstRun(env.sandbox);
    t.assert(env.storage['user_location_name'] === 'Madrid', 'existing canonical location → name NOT overwritten by London');
    t.assert(!env.storage['td_home_location'], 'existing canonical location → legacy key NOT written (nothing to backfill)');

    // Location already set (legacy key only) → NOT overwritten.
    env = makeSandbox({ preferences: {}, signedInOnce: true });
    env.storage['td_home_location'] = JSON.stringify({ name: 'Paris', lat: 48.8566, lon: 2.3522 });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.storage['td_home_location'].includes('Paris'), 'existing legacy location → NOT overwritten by London');
    t.assert(!env.storage['user_location_coords'], 'existing legacy location → canonical keys NOT written');
  });

  // USER REQUEST: developer accounts are NO LONGER force-shown the welcome
  // dialog on every boot — the dev "always show" override was removed. Devs
  // follow the same gates as every other account: server preference → legacy
  // completion → signed-in-once decide, and the wizard only appears for a
  // genuinely first-run dev account.
  await tester.group('handleFirstRun — developer accounts respect the normal welcome gates (no dev override)', async (t) => {
    // Dev + server flag present → skipped (same as non-dev).
    let env = makeSandbox({
      preferences: { has_seen_welcome_message: 'true' },
      signedInOnce: true,
      isDeveloper: true,
    });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'dev user + server "seen" flag → welcome skipped (dev no longer overrides)');

    // Dev + legacy per-email completed key → skipped (same as non-dev).
    env = makeSandbox({
      preferences: {},
      signedInOnce: true,
      isDeveloper: true,
      perEmailSeen: { key: 'has_seen_welcome_message_dev@example.com', value: 'true' },
      identityEmail: 'dev@example.com',
    });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'dev user + legacy per-email completion → welcome skipped');

    // Dev + flat seen key → skipped (same as non-dev).
    env = makeSandbox({
      preferences: { has_seen_welcome_message: true },
      signedInOnce: true,
      isDeveloper: true,
      flatSeen: 'true',
    });
    env.storage['sampleDataImported'] = 'true';
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 0, 'dev user + flat seen + sampleDataImported → welcome skipped');
    t.assert('sampleDataImported' in env.storage, "dev skip leaves the 'sampleDataImported' flag untouched (no forced re-seed)");
    t.assert('has_seen_welcome_message' in env.storage, "dev skip leaves the flat 'has_seen_welcome_message' key untouched");

    // Dev + genuinely fresh account (no seen flags) → welcome SHOWN once
    // (devs still get onboarding for a real first run).
    env = makeSandbox({
      preferences: {},
      signedInOnce: true,
      isDeveloper: true,
    });
    await runHandleFirstRun(env.sandbox);
    t.assert(env.wizardCalls() === 1, 'dev user + genuinely fresh account → welcome shown (normal first-run gate)');
  });

  return tester.report();
}

runTests()
  .then((ok) => { process.exit(ok ? 0 : 1); })
  .catch((err) => {
    console.error('Test runner crashed:', err);
    process.exit(2);
  });
