/**
 * js/rpc-db-resume.mjs — resuming RPC reads across a database outage
 * =============================================================================
 *
 * A database hiccup is a temporary fact, not an answer. The server says so
 * explicitly: `server/db-availability.mjs` answers a read that could not touch
 * the database with `503 { code: 'DATABASE_UNAVAILABLE', retryable: true }`,
 * and the outage middleware makes that the first response a request sees. But
 * on the client a rejected promise is final: the panel that awaited it renders
 * its error branch and stays half-loaded until the user reloads or re-opens it,
 * long after the database is back.
 *
 * This module owns the missing half of that contract:
 *
 *   · `isDatabaseUnavailableError(err)` — is this failure the retryable
 *     database outage the server promised, or an ordinary error that must
 *     propagate untouched? Only an actual 503 answer carrying the
 *     `DATABASE_UNAVAILABLE` code (or the server's own `retryable: true`) is
 *     resumable. OFFLINE/NETWORK/TIMEOUT failures never reach it: they have
 *     their own policies (offline cache-through, outbox replay), and retrying
 *     here would duplicate them.
 *
 *   · `isResumableRead(method)` — may this method be re-issued after the
 *     reconnect? Only reads. A failed WRITE is not retried automatically: the
 *     server may have committed the write and lost the response, so replaying
 *     it is how one tap becomes two trips. Writes keep the retryable error and
 *     the caller (or `js/offline-outbox.mjs`, which has idempotency keys)
 *     decides. The verb list mirrors `js/rpc-cache-policy.mjs`'s rule for what
 *     a write looks like, so the two tables agree about the boundary.
 *
 *   · `createDbRecovery({ probe })` — one shared probe loop behind N waiting
 *     calls. When the first resumable read fails, every other request that
 *     fails in the same outage joins the same wait; the probe runs on one
 *     schedule, not once per caller, and the moment it reports the database is
 *     back, all waiters resume together. A waiter that outlives its budget
 *     rejects with the original retryable error, so the surface still shows a
 *     truthful failure instead of spinning forever.
 *
 * The probe is injected (`API.rpc` passes a `/api/health` GET and reads
 * `body.db === true`) so this module has no window, fetch, or timer dependency
 * in its tests, exactly like `offline-aware-fetch.mjs`.
 */

/** The server's stable code for a database outage (server/db-availability.mjs). */
export const DB_UNAVAILABLE_CODE = 'DATABASE_UNAVAILABLE';

/**
 * How long a resumable read may wait for the database before it gives up.
 * Matches the RPC transport timeout: after a minute the user is better served
 * by a retryable error than by a loader that never resolves.
 */
export const DB_RESUME_BUDGET_MS = 60000;

/** How often the shared probe asks whether the database is back. */
export const DB_PROBE_INTERVAL_MS = 2000;

/**
 * Is this error the retryable database outage?
 *
 * Deliberately narrow: a bare 503 with no body (a proxy, a gateway) is NOT
 * this outage — it has no code and no `retryable`, so the caller sees it
 * immediately. Only the server's own contract qualifies.
 *
 * @param {*} err a thrown value
 * @returns {boolean}
 */
export function isDatabaseUnavailableError(err) {
  if (!err || typeof err !== 'object') return false;
  if (err.code === DB_UNAVAILABLE_CODE) return true;
  return err.status === 503 && err.retryable === true;
}

/**
 * Write-shaped method names, mirroring the rule documented in
 * `js/rpc-cache-policy.mjs`. A method that matches is never replayed
 * automatically, even when its failure is the retryable outage.
 */
const WRITE_VERB_RE = new RegExp(
  '^(?:save|add|create|delete|remove|update|edit|import|export|set|reset|copy'
  + '|duplicate|toggle|reorder|seed|bulk|clear|apply|archive|complete|cancel'
  + '|deploy|start|finish|mark|rename|move|merge|upload|send|submit|log'
  + '|mutate|increment|decrement|wipe|purge|restore|link|unlink)',
  'i'
);

/**
 * May a failed call to this method be re-issued after the database reconnects?
 *
 * Reads only: `get*`, `list*`, `has*`, `search*`, `validate*`, `compute*`,
 * `geocode` and so on all pass; anything named like a mutation does not. The
 * check is on the NAME because that is the only classification available to
 * every call site, and it fails closed — an unfamiliar verb is treated as a
 * write, so the safe cost is one un-resumed read rather than a duplicated
 * write.
 *
 * @param {string} method the RPC method name
 * @returns {boolean}
 */
export function isResumableRead(method) {
  if (typeof method !== 'string' || method.length === 0) return false;
  return !WRITE_VERB_RE.test(method);
}

/**
 * One shared "is the database back yet?" loop behind any number of waiters.
 *
 * The loop probes immediately (the outage may already be over by the time the
 * failure reaches the client), then on `intervalMs`. Probe errors and
 * non-boolean answers count as "not yet" — a health endpoint that cannot
 * answer is not proof of recovery.
 *
 * @param {{probe: () => (boolean|Promise<boolean>), intervalMs?: number, budgetMs?: number}} options
 *   `probe` resolves true when the database is reachable.
 * @returns {{waitForAvailable: (timeoutMs?: number) => Promise<true>, _resetForTest: () => void}}
 */
export function createDbRecovery(options) {
  const opts = options || {};
  const probe = typeof opts.probe === 'function' ? opts.probe : null;
  const intervalMs = (typeof opts.intervalMs === 'number' && opts.intervalMs > 0)
    ? opts.intervalMs
    : DB_PROBE_INTERVAL_MS;
  const defaultBudgetMs = (typeof opts.budgetMs === 'number' && opts.budgetMs > 0)
    ? opts.budgetMs
    : DB_RESUME_BUDGET_MS;

  let waiters = [];
  let looping = false;

  function _remove(waiter) {
    const i = waiters.indexOf(waiter);
    if (i >= 0) waiters.splice(i, 1);
  }

  function _resolveAll() {
    const pending = waiters;
    waiters = [];
    looping = false;
    for (let i = 0; i < pending.length; i++) {
      const w = pending[i];
      if (w.timer) clearTimeout(w.timer);
      w.resolve(true);
    }
  }

  function _sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  async function _loop() {
    if (looping) return;
    looping = true;
    while (waiters.length > 0) {
      let available = false;
      try {
        available = !!(probe && await probe());
      } catch (_) {
        available = false; // a probe that cannot answer is not recovery
      }
      if (available) { _resolveAll(); return; }
      if (!waiters.length) break;
      await _sleep(intervalMs);
    }
    looping = false;
  }

  /**
   * Resolve when the database is reachable again; reject after the budget.
   * Every concurrent caller shares the one loop and one probe schedule.
   *
   * @param {number} [timeoutMs] this waiter's budget (the default is `budgetMs`)
   * @returns {Promise<true>}
   */
  function waitForAvailable(timeoutMs) {
    const budgetMs = (typeof timeoutMs === 'number' && timeoutMs > 0)
      ? timeoutMs
      : defaultBudgetMs;
    return new Promise(function (resolve, reject) {
      const waiter = { resolve: resolve, reject: reject, timer: null };
      waiter.timer = setTimeout(function () {
        _remove(waiter);
        const err = new Error('API.rpc: the database did not come back within ' + budgetMs + 'ms');
        err.code = DB_UNAVAILABLE_CODE;
        err.retryable = true;
        reject(err);
      }, budgetMs);
      // In Node a timer would hold the process open; in a browser `setTimeout`
      // returns a number, so the guard is what keeps this module portable.
      if (waiter.timer && typeof waiter.timer.unref === 'function') waiter.timer.unref();
      waiters.push(waiter);
      _loop();
    });
  }

  /** Drop every waiter and stop probing (tests; no product caller). */
  function _resetForTest() {
    const pending = waiters;
    waiters = [];
    looping = false;
    for (let i = 0; i < pending.length; i++) {
      if (pending[i].timer) clearTimeout(pending[i].timer);
    }
  }

  return { waitForAvailable: waitForAvailable, _resetForTest: _resetForTest };
}
