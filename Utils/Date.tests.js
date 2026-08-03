/**
 * Utils/Date.tests.js — PR-R5.2
 * Tests for formatDateYMD: formatting, separators, invalid inputs.
 */
import { formatDateYMD } from './Date.mjs';

const assert = (condition, message) => {
  if (!condition) {
    console.error('Utils/Date.tests.js FAILED:', message);
    process.exit(1);
  }
};

// ── Basic formatting with default separator ─────────────────────────
(function () {
  // Use a fixed date: 2026-07-09
  const d = new Date('2026-07-09T12:00:00Z');
  const result = formatDateYMD(d, 'UTC');
  assert(result === '2026-07-09', 'basic YMD format: ' + result);
})();

// ── Custom separator ────────────────────────────────────────────────
(function () {
  const d = new Date('2026-07-09T12:00:00Z');
  const result = formatDateYMD(d, 'UTC', '');
  assert(result === '20260709', 'empty separator compacts: ' + result);
})();

// ── Different separator (slash) ─────────────────────────────────────
(function () {
  const d = new Date('2026-01-15T00:00:00Z');
  const result = formatDateYMD(d, 'UTC', '/');
  assert(result === '2026/01/15', 'slash separator: ' + result);
})();

// ── String date input ───────────────────────────────────────────────
(function () {
  const result = formatDateYMD('2026-12-25', 'UTC');
  assert(result === '2026-12-25', 'string date input works: ' + result);
})();

// ── Different timezone ──────────────────────────────────────────────
(function () {
  // Midnight UTC on Jan 1 = 7pm Dec 31 in America/New_York
  const d = new Date('2026-01-01T00:00:00Z');
  const result = formatDateYMD(d, 'America/New_York');
  assert(result === '2025-12-31', 'timezone-aware formatting: ' + result);
})();

// ── Invalid date (NaN) — throws a clear error ──────────────────────
(function () {
  let threw = false;
  let errorMsg = '';
  try {
    formatDateYMD('not-a-date', 'UTC');
  } catch (e) {
    threw = true;
    errorMsg = e.message || '';
  }
  assert(threw, 'invalid date string should throw (fail-loud)');
  assert(errorMsg.includes('Invalid'), 'error message describes the issue: ' + errorMsg);
})();

// ── Default timezone when none provided ─────────────────────────────
(function () {
  const d = new Date('2026-07-09T12:00:00Z');
  const result = formatDateYMD(d);
  // Falls back to process.env.TZ or 'UTC'
  assert(typeof result === 'string' && result.length > 0, 'default timezone produces a string result');
})();

// ── Timestamp input ─────────────────────────────────────────────────
(function () {
  const ts = new Date('2026-07-09T00:00:00Z').getTime();
  const result = formatDateYMD(ts, 'UTC');
  assert(result === '2026-07-09', 'timestamp input works: ' + result);
})();

console.log('Utils/Date.tests.js: all tests passed');
