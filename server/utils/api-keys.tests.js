/**
 * server/utils/api-keys.tests.js
 * Unit tests for server/utils/api-keys.js — the helpers that power
 * /api/auth/api-keys' server-side merge. Pure functions only so we can
 * exercise edge cases (dev wins, whitespace-only fallback, all-empty
 * shape contract, non-dev security gate) without Express + Mongo.
 *
 * Run with: `node server/utils/api-keys.tests.js`
 * Exit code: 0 on success, 1 on any failed assertion.
 */
const { normalizeEnv, buildEffectiveApiKeys } = require('./api-keys');

let passed = 0;
let failed = 0;

function assertEq(actual, expected, msg) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed++;
    console.log(`  ✓ ${msg}`);
  } else {
    failed++;
    console.error(`  ✗ ${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function t(name, fn) {
  console.log(`\n${name}`);
  fn();
}

// ─────────────────────────────────────────────────────────────────────────
// buildEffectiveApiKeys — the merge
// ─────────────────────────────────────────────────────────────────────────

t('buildEffectiveApiKeys: devEnvKeys takes priority over user.apiKeys', () => {
  const out = buildEffectiveApiKeys(
    { openweather: 'user-key-1', nasa: '', ipgeolocation: 'user-key-3' },
    { openweather: 'dev-key-1', nasa: 'dev-key-2', ipgeolocation: '', openrouteservice: 'dev-route', unsplash: 'dev-unsplash' }
  );
  assertEq(out.openweather, 'dev-key-1', 'openweather: dev wins when both populated');
  assertEq(out.nasa, 'dev-key-2', 'nasa: dev fills empty user slot');
  assertEq(out.ipgeolocation, 'user-key-3', 'ipgeolocation: user floor when dev empty');
  assertEq(out.openrouteservice, 'dev-route', 'openrouteservice: dev-only path preserved');
  assertEq(out.unsplash, 'dev-unsplash', 'unsplash: dev-only path preserved');
});

t('buildEffectiveApiKeys: whitespace-only dev env falls back to user key', () => {
  // Regression for the "export OPENWEATHER_KEY='   '" bug class — dev set
  // the variable but only with whitespace, so the runtime key should
  // still fall through to the user-side key instead of locking the user
  // out of weather because the dev's blank env masquerades as a real key.
  const out = buildEffectiveApiKeys(
    { openweather: 'user-real-key' },
    { openweather: '   ' }
  );
  assertEq(out.openweather, 'user-real-key', 'whitespace-only dev key does not mask user key');
});

t('buildEffectiveApiKeys: shape contract — all canonical keys always present as strings (never undefined)', () => {
  const out = buildEffectiveApiKeys({}, {});
  assertEq(Object.keys(out).sort(), ['ipgeolocation', 'nasa', 'openrouteservice', 'opentripmap', 'openweather', 'unsplash'], 'all canonical names present');
  assertEq(out.openweather, '', 'openweather is empty string, not undefined');
  assertEq(out.nasa, '', 'nasa is empty string, not undefined');
  assertEq(out.ipgeolocation, '', 'ipgeolocation is empty string, not undefined');
  assertEq(out.unsplash, '', 'unsplash is empty string, not undefined');
  assertEq(out.opentripmap, '', 'opentripmap is empty string, not undefined');
  assertEq(Object.values(out).every(v => v === ''), true, 'contains only empty-string values');
});

t('buildEffectiveApiKeys: undefined inputs default to empty objects (safe before user loads)', () => {
  const out = buildEffectiveApiKeys(undefined, undefined);
  assertEq(Object.keys(out).length, 6, 'default empty inputs still produce shape contract');
  assertEq(out.openweather, '', 'undefined apiKeys still gives empty string');
  assertEq(out.nasa, '', 'undefined devEnvKeys still gives empty string');
});

t('buildEffectiveApiKeys: null inputs default to empty objects', () => {
  const out = buildEffectiveApiKeys(null, null);
  assertEq(out.openweather, '', 'null inputs collapse to empty string per name');
});

t('buildEffectiveApiKeys: non-dev caller — passing {} as devEnvKeys gives user-only result (no .env leak)', () => {
  // Simulates the server.js `user.isDeveloper ? getDevEnvKeys() : {}` gate.
  // Essential: even if a developer accidentally set OPENWEATHER_KEY in
  // their local .env, a non-dev caller must NEVER see it.
  const out = buildEffectiveApiKeys(
    { openweather: 'user-only-key' },
    {}
  );
  assertEq(out.openweather, 'user-only-key', '.env never leaks through when caller passes {}');
  assertEq(out.nasa, '', 'absent user key still maps to empty string');
});

t('buildEffectiveApiKeys: ground-truth fallback — both empty → all empty strings', () => {
  const out = buildEffectiveApiKeys(
    { openweather: '', nasa: '', ipgeolocation: '' },
    { openweather: '', nasa: '', ipgeolocation: '', openrouteservice: '' }
  );
  // Insertion-order-agnostic comparison so the test stays valid if the
  // DEV_ENV_NAMES declaration order ever shifts.
  assertEq(Object.values(out).every(v => v === ''), true, 'all-empty input gives all-empty output');
  assertEq(Object.keys(out).sort(), ['ipgeolocation', 'nasa', 'openrouteservice', 'opentripmap', 'openweather', 'unsplash'], 'all canonical names still emitted');
});

// ─────────────────────────────────────────────────────────────────────────
// normalizeEnv — the env-var preprocessor
// ─────────────────────────────────────────────────────────────────────────

t('normalizeEnv: trims + strips trailing semicolon + strips matching quotes', () => {
  assertEq(normalizeEnv('  abc123  '), 'abc123', 'trims surrounding whitespace');
  assertEq(normalizeEnv('abc123;'), 'abc123', 'strips trailing semicolon');
  assertEq(normalizeEnv('"abc123"'), 'abc123', 'strips surrounding double quotes');
  assertEq(normalizeEnv("'abc123'"), 'abc123', 'strips surrounding single quotes');
  assertEq(normalizeEnv('  " abc123 " ;'), 'abc123', 'combo: trim + strip semicolon + strip quotes');
  assertEq(normalizeEnv('""'), '', 'lone quoted-empty string collapses to empty');
  assertEq(normalizeEnv("''"), '', 'lone single-quoted-empty string collapses to empty');
});

t('normalizeEnv: edge cases — null / undefined / whitespace-only → empty string', () => {
  assertEq(normalizeEnv(''), '', 'empty in → empty out');
  assertEq(normalizeEnv(null), '', 'null in → empty out');
  assertEq(normalizeEnv(undefined), '', 'undefined in → empty out');
  assertEq(normalizeEnv('   '), '', 'whitespace-only in → empty out (so whitespace dev env does not mask user key)');
});

t('normalizeEnv: number coerces to string', () => {
  // Some env-read libs may yield numbers for short numeric env vars
  // (e.g. PORT=3000). String() coercion protects buildEffectiveApiKeys
  // from a downstream .trim() explosion.
  assertEq(normalizeEnv(3000), '3000', 'number in → "3000" out');
});

console.log(`\n=== ${passed} passed, ${failed} failed ===`);
process.exit(failed === 0 ? 0 : 1);
