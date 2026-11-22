/**
 * js/offline-aware-fetch.mjs — PR-R1.10 task 2
 * ─────────────────────────────────────────────────────────────────────────
 * Offline-aware fetch wrapper. Every network-backed surface that routes
 * through `js/api.service.mjs` (rpc + apiRequest) can opt into the unified
 * resilience policy defined in the roadmap (PR-R1.10):
 *
 *   - OFFLINE short-circuit: when ConnectionMonitor reports `offline`, a
 *     stable `OFFLINE` error is thrown before any network attempt — no
 *     `TypeError: Failed to fetch` reaches the UI.
 *   - Degraded retry: when ConnectionMonitor reports `degraded` (2g /
 *     slow-2g / saveData) and the request is an idempotent read
 *     (GET/HEAD/OPTIONS), the request is retried with bounded jittered
 *     exponential backoff (max 3 total attempts, base 1s, cap 8s). Retries
 *     happen ONLY on transport failures — never on HTTP error responses.
 *   - Never retry writes: POST/PUT/DELETE are never retried automatically.
 *   - Stable public error codes: `OFFLINE`, `DEGRADED`, `TIMEOUT`, `NETWORK`
 *     are attached to thrown errors as `.code` so UI surfaces can map copy
 *     without re-parsing raw fetch messages.
 *   - Monitor reporting: every gate/retry decision reports into
 *     `ConnectionMonitor.reportError()` when a monitor is present, so the
 *     connection badge and diagnostics stay consistent.
 *
 * Passthrough guarantee: when NO monitor is present (Node tests, non-shell
 * pages, pre-boot), `offlineAwareFetch` is an exact passthrough to `fetch` —
 * same return value, same error identity, no gating, no retry. This keeps
 * the existing `js/api.service.tests.js` identity pins (`err === networkError`)
 * and any non-shell consumers unchanged.
 *
 * Test seams: `_setMonitorForTest`, `_setSleepForTest`, `_resetForTest` allow
 * deterministic tests without a browser or real timers.
 */

export const OFFLINE_CODES = Object.freeze({
  OFFLINE: 'OFFLINE',
  DEGRADED: 'DEGRADED',
  TIMEOUT: 'TIMEOUT',
  NETWORK: 'NETWORK',
});

const RETRYABLE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAX_ATTEMPTS = 3; // total attempts for a degraded idempotent read (1 initial + 2 retries)
const BASE_DELAY_MS = 1000;
const CAP_DELAY_MS = 8000;

let _monitor = null;
let _sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function _setMonitorForTest(monitor) { _monitor = monitor; }
export function _setSleepForTest(fn) { _sleepFn = fn; }
export function _resetForTest() {
  _monitor = null;
  _sleepFn = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
}

function getMonitor() {
  if (_monitor) return _monitor;
  try {
    if (typeof window !== 'undefined' && window.ConnectionMonitor) return window.ConnectionMonitor;
  } catch (_) { /* no monitor — passthrough */ }
  return null;
}

/** @returns {'offline'|'degraded'|'online'|null} — null means "no monitor / don't gate". */
export function getMonitorStatus() {
  const m = getMonitor();
  if (!m || typeof m.getStatus !== 'function') return null;
  try { return m.getStatus(); } catch (_) { return null; }
}

function isRetryableRead(method) {
  return RETRYABLE_METHODS.has(String(method || 'GET').toUpperCase());
}

/**
 * Is this failure a CONNECTION failure — the kind that says "the network is
 * gone", never an HTTP/server answer?
 *
 * ONE owner, shared by `offlineAwareFetch`'s consumers: `api.service.mjs` uses
 * it to decide whether a declared read may answer from the offline store, for
 * BOTH transports (`API.rpc`'s cache-through and the `apiGet` endpoint helper).
 * Two private copies of this rule is how one path would serve a cached copy
 * after a 500 while the other correctly refused.
 *
 * A TIMEOUT is deliberately NOT a connection failure: the server is reachable,
 * just slow, and answering from the store would hide that. An `err.status` (or
 * any HTTP answer) is not one either — the network works, the request failed.
 *
 * @param {*} err any thrown value
 * @returns {boolean}
 */
export function isConnectionFailure(err) {
  if (!err) return false;
  if (err.code === OFFLINE_CODES.OFFLINE) return true;
  // The offline-aware wrapper re-codes an exhausted fetch failure as NETWORK
  // (with the original TypeError as `cause`); the browser's monitor is what
  // normally flips, so this is the code the real offline path carries.
  if (err.code === OFFLINE_CODES.NETWORK) return true;
  if (err.code === OFFLINE_CODES.TIMEOUT) return false; // the server is reachable, just slow
  if (err.status) return false; // an HTTP answer came back — the network works
  if (getMonitorStatus() === 'offline') return true;
  try {
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return true;
  } catch (_) { /* fall through */ }
  return err.name === 'TypeError'; // fetch's network failure (DNS/refused/CORS)
}

/** Jittered exponential backoff matching server/external-http.js (50–100% jitter, cap 8× base). */
export function jitteredDelay(attempt, baseMs = BASE_DELAY_MS) {
  const exponential = Math.min(Math.pow(2, attempt), 8) * baseMs;
  return Math.floor(exponential * (0.5 + Math.random() * 0.5));
}

function makeError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause !== undefined) err.cause = cause;
  return err;
}

function reportError(dto) {
  const m = getMonitor();
  if (m && typeof m.reportError === 'function') {
    try { m.reportError(dto); } catch (_) { /* monitor errors are isolated */ }
  }
}

/**
 * Offline-aware fetch. See the module header for the full policy.
 *
 * @param {RequestInfo} input
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
export async function offlineAwareFetch(input, init) {
  const status = getMonitorStatus();

  // Passthrough guarantee — no monitor means "no gating, no retry, no wrapping".
  if (status === null) return fetch(input, init);

  const method = (init && init.method) || 'GET';
  const retryable = isRetryableRead(method);

  // Full offline → short-circuit before any network attempt.
  if (status === 'offline') {
    const err = makeError(OFFLINE_CODES.OFFLINE, 'You are offline. Check your connection and try again.');
    reportError({ code: OFFLINE_CODES.OFFLINE, message: err.message });
    throw err;
  }

  const degraded = status === 'degraded';
  // Only degraded idempotent reads get the bounded retry budget.
  const maxAttempts = (degraded && retryable) ? MAX_ATTEMPTS : 1;

  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1 && _sleepFn) await _sleepFn(jitteredDelay(attempt - 2));
    try {
      const res = await fetch(input, init);
      // A 503 is a server-unavailable answer (not a transport throw). Report it so
      // ConnectionMonitor can auto-fallback to read-only offline mode after repeated
      // failures, but still return the response to the caller unchanged.
      if (res && res.status === 503) {
        reportError({ code: 'SERVICE_UNAVAILABLE', message: 'Service unavailable (503).' });
      } else if (res && res.ok) {
        reportError(null);
      }
      return res;
    } catch (err) {
      lastErr = err;
      // Timeout/abort is a distinct code and is never retried.
      if (err && err.name === 'AbortError') {
        const te = makeError(OFFLINE_CODES.TIMEOUT, (err && err.message) || 'Request timed out.', err);
        reportError({ code: OFFLINE_CODES.TIMEOUT, message: te.message });
        throw te;
      }
      // Transport failure — retry only while attempts remain (degraded reads only).
      if (attempt >= maxAttempts) break;
    }
  }

  // Exhausted the retry budget (or non-retryable) → stable NETWORK code.
  const message = (lastErr && lastErr.message) || 'Network request failed.';
  reportError({ code: OFFLINE_CODES.NETWORK, message });
  throw makeError(OFFLINE_CODES.NETWORK, message, lastErr);
}

export default offlineAwareFetch;
