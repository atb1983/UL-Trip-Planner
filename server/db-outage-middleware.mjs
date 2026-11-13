/**
 * server/db-outage-middleware.mjs — the database outage as HTTP, before and
 * after the session store.
 *
 * Two different requests meet a stopped database:
 *
 *   1. ONE THAT ARRIVES WHILE WE ALREADY KNOW (the driver's disconnect event has
 *      tripped `isDatabaseUnavailable()`). Without a gate, such a request still
 *      enters express-session, which asks connect-mongo for the session and
 *      waits out `serverSelectionTimeoutMS` (15s) before failing. The gate
 *      answers immediately, so the outage is a 503 in milliseconds rather than
 *      a hung request — measured against a killed mongod.
 *
 *   2. THE FIRST ONE AFTER THE LOSS. The flag is not set yet, so express-session
 *      reads the store, the store throws `MongoServerSelectionError`, and
 *      express-session hands that error to Express — whose default handler
 *      rendered a 500 stack page (the measured pre-fix behaviour). The error
 *      handler below maps that store failure to the SAME retryable contract
 *      every route guard already answers, and records the flag so request 2
 *      takes the fast path.
 *
 * Why this is not just a route guard: `req.isAuthenticated()` is FALSE when the
 * store cannot be read — the session never loaded — so a guard placed after the
 * session middleware cannot tell "unreachable store" from "anonymous user"
 * except through the flag, and by then the request may already have failed in
 * the store. These two live at the session boundary, which is where the
 * distinction actually exists.
 *
 * The 401 is the answer that must never be sent: `js/api.service.mjs` treats a
 * 401 as proof the session is dead and clears the user's identity and local
 * data. A database outage is the one case where that proof does not exist.
 */

import {
  databaseUnavailableBody,
  databaseUnavailablePageHtml,
  isDatabaseUnavailable,
  markDatabaseUnavailable,
} from './db-availability.mjs';

/** Health probes answer whether the DB is reachable — they must not be gated. */
const HEALTH_PREFIX = '/api/health';

/**
 * Extensions that are ASSETS, not documents. A static asset does not need a
 * session, so a navigation outage must not replace the shell's CSS/JS with the
 * maintenance page.
 */
const STATIC_ASSET_RE = /\.(?:css|js|mjs|cjs|map|png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|eot|json|txt|xml|webmanifest|mp4|webm|pdf|wasm)$/i;

/**
 * Driver error names/codes that mean "the database is unreachable", as opposed
 * to a bug in a handler. Names are checked by prefix so the list does not rot
 * when the driver adds a subclass; codes are the socket-level failures a
 * stopped local server produces (`ECONNREFUSED`, measured).
 */
const STORE_ERROR_NAME_RE = /^(?:Mongo|Mongoose)/;
const STORE_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ETIMEOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EPIPE',
]);

/**
 * Is this the session store failing to reach MongoDB?
 *
 * Deliberately narrow: an unrelated handler error must keep its 500, because
 * masking a real bug as "temporarily unavailable" is how outages become
 * undiagnosable.
 *
 * @param {unknown} err
 * @returns {boolean}
 */
export function isSessionStoreFailure(err) {
  if (!err || typeof err !== 'object') return false;
  const name = String(err.name || (err.constructor && err.constructor.name) || '');
  if (STORE_ERROR_NAME_RE.test(name)) return true;
  return STORE_ERROR_CODES.has(String(err.code || ''));
}

function sendJsonUnavailable(res) {
  return res.status(503).json(databaseUnavailableBody());
}

function sendPageUnavailable(res) {
  return res.status(503).type('html').send(databaseUnavailablePageHtml());
}

/** A browser asking for a document — not an asset, not a JSON caller. */
function isDocumentNavigation(req, path) {
  if (!req || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  if (STATIC_ASSET_RE.test(path)) return false;
  if (typeof req.accepts !== 'function') return false;
  return req.accepts(['html', 'json']) === 'html';
}

/**
 * Fail fast when the database is ALREADY known unreachable.
 *
 * Mounted before the session middleware. `/api` answers the retryable 503 JSON
 * every guarded route would have produced; a document navigation gets the same
 * maintenance page the server sends for a page load during an outage; health
 * probes and static assets pass through untouched so the shell can still boot
 * and the reconnect banner can still poll.
 *
 * @param {{isUnavailable?: Function}} [deps] test seams
 * @returns {Function} express middleware
 */
export function createDatabaseOutageGate(deps = {}) {
  const unavailable = deps.isUnavailable || isDatabaseUnavailable;
  return function databaseOutageGate(req, res, next) {
    if (!unavailable()) return next();
    const path = String((req && req.path) || '');
    if (path.indexOf(HEALTH_PREFIX) === 0) return next();
    if (path.indexOf('/api') === 0) return sendJsonUnavailable(res);
    if (isDocumentNavigation(req, path)) return sendPageUnavailable(res);
    return next();
  };
}

/**
 * Map a session-store failure to the outage contract and record the flag.
 *
 * Mounted immediately after the session middleware, so it is the first handler
 * to see the store's error. Anything that is not a database failure continues
 * to the next error handler unchanged.
 *
 * @param {{isUnavailable?: Function, markUnavailable?: Function}} [deps] test seams
 * @returns {Function} express error middleware
 */
export function createSessionStoreErrorHandler(deps = {}) {
  const mark = deps.markUnavailable || markDatabaseUnavailable;
  return function sessionStoreErrorHandler(err, req, res, next) {
    if (!err) return next();
    if (!isSessionStoreFailure(err)) return next(err);
    // Name only — never the message, which can carry the cluster host. Sanctioned
    // seam (AGENTS.md §4.5); the transition itself is the operator's signal.
    mark('session store: ' + String(err.name || 'error'));
    const path = String((req && req.path) || '');
    if (path.indexOf('/api') === 0) return sendJsonUnavailable(res);
    return sendPageUnavailable(res);
  };
}
