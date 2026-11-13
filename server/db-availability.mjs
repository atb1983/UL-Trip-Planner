/**
 * server/db-availability.mjs — is the database reachable RIGHT NOW?
 *
 * Different question from readiness (`computeReadiness`), which says whether the
 * process finished booting. This is the one narrow fact the request guards need.
 *
 * When Mongo goes away, the session store cannot be read, so
 * `req.isAuthenticated()` is false for a user who is perfectly well signed in.
 * Answering 401 from that state made the whole app look like it had forgotten
 * them — and the browser is taught to trust a 401: `js/api.service.mjs` hands it
 * to `globalHandleSessionInvalidated`, which clears the identity and wipes local
 * user data. A database hiccup therefore signed people out of their own trip.
 *
 * The flag TRIPS on the driver's own disconnect/error events and CLEARS when the
 * connection comes back. It starts CLEAR on purpose: a test that never opens a
 * database, or a process that has not connected yet, is not "unavailable" —
 * only a connection this app established and then lost is.
 */

/** The code clients switch on. Stable: it is part of the HTTP contract. */
export const DATABASE_UNAVAILABLE_CODE = 'DATABASE_UNAVAILABLE';

let databaseUnavailable = false;

/** @returns {boolean} true only after a live connection was lost. */
export function isDatabaseUnavailable() {
  return databaseUnavailable;
}

/**
 * Record that the database was lost.
 * @param {string} [reason] short operator-facing reason, never sent to clients.
 */
export function markDatabaseUnavailable(reason) {
  if (!databaseUnavailable && reason) {
    try {
      // Sanctioned seam (AGENTS.md §4.5). No connection string, no user data —
      // just the transition, so an operator can correlate it with the outage.
      console.warn('[DB] database unavailable — authenticated requests will answer 503: ' + String(reason));
    } catch (_) { /* logging must never throw */ }
  }
  databaseUnavailable = true;
}

/** Record that the database answered again. */
export function markDatabaseAvailable() {
  databaseUnavailable = false;
}

/** Test seam: forget the transition history. */
export function resetDatabaseAvailability() {
  databaseUnavailable = false;
}

/**
 * Bind the flag to a Mongoose connection's lifecycle.
 *
 * Accepts any object with `.on` and `.readyState` so tests can pass a fake. A
 * connection that is ALREADY ready clears the flag, which handles the ordering
 * where `connect()` resolved before this ran.
 *
 * @param {{on?: Function, readyState?: number}} connection
 * @returns {boolean} whether listeners were attached
 */
export function watchDatabaseAvailability(connection) {
  if (!connection || typeof connection.on !== 'function') return false;
  connection.on('disconnected', () => markDatabaseUnavailable('disconnected'));
  connection.on('error', (err) => markDatabaseUnavailable(err && err.message ? 'error: ' + err.message : 'error'));
  connection.on('connected', () => markDatabaseAvailable());
  if (connection.readyState === 1) markDatabaseAvailable();
  return true;
}

/**
 * The body an API caller gets while the database is unreachable.
 *
 * Deliberately says the work is retryable and that nothing was lost: the honest
 * state is "we cannot read your session right now", not "you are signed out".
 *
 * @param {string} [message]
 */
export function databaseUnavailableBody(message) {
  return {
    error: message || 'The service is temporarily unavailable. Your data is safe — please retry in a moment.',
    code: DATABASE_UNAVAILABLE_CODE,
    retryable: true,
  };
}

/**
 * The page a browser NAVIGATION gets while the database is unreachable.
 *
 * A redirect to /login.html was the dishonest answer: it told a signed-in user
 * they were anonymous, and the sign-in they then tried would fail on the same
 * unreachable store. Static markup, no interpolated values, no external assets.
 */
export function databaseUnavailablePageHtml() {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta http-equiv="refresh" content="20">'
    + '<title>Temporarily unavailable</title>'
    + '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
    + 'background:#12151a;color:#e8eaed;font:16px/1.5 system-ui,-apple-system,sans-serif;padding:24px}'
    + 'main{max-width:32rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0;color:#b6bcc6}</style>'
    + '</head><body><main><h1>Reconnecting to your data</h1>'
    + '<p>Your trip is safe, but the database is not answering right now, so we cannot '
    + 'confirm who is signed in. This page retries automatically — reload in a moment.</p>'
    + '</main></body></html>';
}
