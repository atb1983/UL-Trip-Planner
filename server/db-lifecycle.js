'use strict';

/**
 * server/db-lifecycle.js — PR-R1.9 database lifecycle and readiness.
 *
 * Owns the three operational concerns the roadmap groups under "database
 * lifecycle":
 *
 *  1. The single Mongo connection policy (explicit timeouts + server API).
 *  2. Liveness vs. readiness computation (pure, testable).
 *  3. Graceful SIGINT/SIGTERM shutdown sequencing.
 *
 * Connection convergence decision (roadmap task 1): Mongoose and the
 * native MongoDB driver are BOTH required as APIs — Mongoose for the User
 * model (schema middleware, password hashing, `select('+password')`), the
 * native driver for raw `db.collection()` access and the MongoStore session
 * store. They converge on ONE connection pool: Mongoose is the connection
 * owner, and the native `Db` / `MongoClient` are derived from
 * `mongoose.connection` (`.db` and `.getClient()`). server.js passes
 * MongoStore a clientPromise that resolves to the same client after boot,
 * eliminating the second standalone `MongoClient` pool.
 */

const { ServerApiVersion } = require('mongodb');

/**
 * Explicit defaults for every tunable the roadmap requires. Each value is
 * deliberately bounded so a misconfigured deployment fails fast instead of
 * hanging on the driver's open-ended defaults.
 *
 *   - serverSelectionTimeoutMS: how long the driver searches for a
 *     reachable server before an operation errors (MongoDB default: 30s).
 *   - connectTimeoutMS: TCP/TLS connect budget per socket.
 *   - socketTimeoutMS: inactivity budget per socket operation.
 *   - maxPoolSize: max concurrent sockets per connection.
 *   - waitQueueTimeoutMS: how long a queued operation waits for a free
 *     socket before erroring.
 *   - heartbeatFrequencyMS: server-monitor heartbeat interval; also bounds
 *     how quickly Mongoose observes a lost connection.
 */
const DEFAULT_MONGO_OPTIONS = Object.freeze({
  serverSelectionTimeoutMS: 15000,
  connectTimeoutMS: 15000,
  socketTimeoutMS: 45000,
  maxPoolSize: 50,
  waitQueueTimeoutMS: 15000,
  heartbeatFrequencyMS: 10000,
  serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
});

const ENV_MONGO_TIMEOUTS = {
  serverSelectionTimeoutMS: 'MONGO_SERVER_SELECTION_TIMEOUT_MS',
  connectTimeoutMS: 'MONGO_CONNECT_TIMEOUT_MS',
  socketTimeoutMS: 'MONGO_SOCKET_TIMEOUT_MS',
  maxPoolSize: 'MONGO_MAX_POOL_SIZE',
  waitQueueTimeoutMS: 'MONGO_WAIT_QUEUE_TIMEOUT_MS',
  heartbeatFrequencyMS: 'MONGO_HEARTBEAT_FREQUENCY_MS',
};

// Upper ceiling per option. Environment overrides are clamped to these so
// a typo like `MONGO_SOCKET_TIMEOUT_MS=999999999` cannot produce a
// near-unbounded value — the "never unbounded" contract holds for overrides
// as well as defaults.
const MAX_MONGO_OPTION = {
  serverSelectionTimeoutMS: 60000,
  connectTimeoutMS: 60000,
  socketTimeoutMS: 300000,
  maxPoolSize: 500,
  waitQueueTimeoutMS: 60000,
  heartbeatFrequencyMS: 30000,
};

function toPositiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Build the explicit Mongo driver options for this environment. Environment
 * variables override the documented defaults; invalid/negative values fall
 * back to the defaults (fail-safe, never unbounded).
 *
 * @param {Object} [env=process.env]
 * @returns {{serverSelectionTimeoutMS: number, connectTimeoutMS: number, socketTimeoutMS: number, maxPoolSize: number, waitQueueTimeoutMS: number, heartbeatFrequencyMS: number, serverApi: Object}}
 */
function getMongoDriverOptions(env = {}) {
  const options = {};
  for (const [key, envKey] of Object.entries(ENV_MONGO_TIMEOUTS)) {
    const parsed = toPositiveInt(env[envKey], DEFAULT_MONGO_OPTIONS[key]);
    const ceiling = MAX_MONGO_OPTION[key] != null ? MAX_MONGO_OPTION[key] : parsed;
    options[key] = Math.min(parsed, ceiling);
  }
  options.serverApi = { ...DEFAULT_MONGO_OPTIONS.serverApi };
  return options;
}

/**
 * Pure readiness computation. Given the live boolean state of each required
 * dependency, return whether the process is ready plus which dependencies
 * are unreachable. Pure and testable — the route and the integration tests
 * share this one function so the contract cannot drift.
 *
 * @param {{mongoose?: boolean, mongoClient?: boolean, sessionStore?: boolean}} state
 * @returns {{ready: boolean, dependencies: {mongoose: boolean, mongoClient: boolean, sessionStore: boolean}, unreachable: string[]}}
 */
function computeReadiness(state = {}) {
  const dependencies = {
    mongoose: state.mongoose === true,
    mongoClient: state.mongoClient === true,
    sessionStore: state.sessionStore === true,
  };
  const unreachable = Object.keys(dependencies).filter((key) => !dependencies[key]);
  return { ready: unreachable.length === 0, dependencies, unreachable };
}

/**
 * Create a graceful shutdown manager. On `shutdown()`:
 *
 *  1. Stop accepting new connections and drain in-flight HTTP requests
 *     (`server.close()` resolves when existing connections finish).
 *  2. Close the Vite dev middleware when running in development.
 *  3. Disconnect Mongoose — which closes the single shared connection pool
 *     that also backs MongoStore, so no separate session-store close is
 *     needed.
 *  4. A force-exit timer backs every step so a stuck drain cannot hang the
 *     process indefinitely.
 *
 * `installSignalHandlers()` wires SIGINT/SIGTERM to `shutdown()` and
 * returns an uninstall function (used by tests so no stray listeners leak).
 *
 * @param {Object} deps
 * @param {import('http').Server} deps.server The `app.listen()` server.
 * @param {Object|null} [deps.vite] Vite dev server (null in production).
 * @param {Object} deps.mongoose
 * @param {Console} [deps.logger=console]
 * @param {number} [deps.forceTimeoutMs=15000]
 * @param {NodeJS.Process} [deps.processRef=process] Injectable for tests.
 * @returns {{shutdown: Function, installSignalHandlers: Function, isShuttingDown: Function}}
 */
function createShutdownManager({ server, vite, mongoose, logger = console, forceTimeoutMs = 15000, processRef = process }) {
  if (!server || typeof server.close !== 'function') {
    throw new Error('createShutdownManager requires an http server with server.close()');
  }
  let shuttingDown = false;
  const log = (msg) => {
    if (logger && typeof logger.log === 'function') logger.log(msg);
  };
  const error = (msg) => {
    if (logger && typeof logger.error === 'function') logger.error(msg);
  };

  async function shutdown(reason) {
    if (shuttingDown) return { alreadyShuttingDown: true };
    shuttingDown = true;
    log(`[SHUTDOWN] ${reason} — draining HTTP, closing Vite + Mongo`);

    const forceTimer = setTimeout(() => {
      error(`[SHUTDOWN] force-exit after ${forceTimeoutMs}ms timeout`);
      if (processRef && typeof processRef.exit === 'function') processRef.exit(1);
    }, forceTimeoutMs);
    if (forceTimer.unref) forceTimer.unref();

    try {
      await new Promise((resolve) => server.close(() => resolve()));
      if (vite && typeof vite.close === 'function') {
        await vite.close();
      }
      if (mongoose && typeof mongoose.disconnect === 'function') {
        await mongoose.disconnect();
      }
      clearTimeout(forceTimer);
      log('[SHUTDOWN] complete');
      return { ok: true };
    } catch (err) {
      clearTimeout(forceTimer);
      error('[SHUTDOWN] error during shutdown: ' + (err && err.message ? err.message : String(err)));
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  function installSignalHandlers() {
    const onSignal = (signal) => {
      shutdown(signal);
    };
    if (processRef && typeof processRef.on === 'function') {
      processRef.on('SIGINT', onSignal);
      processRef.on('SIGTERM', onSignal);
    }
    return function uninstall() {
      if (processRef && typeof processRef.removeListener === 'function') {
        processRef.removeListener('SIGINT', onSignal);
        processRef.removeListener('SIGTERM', onSignal);
      }
    };
  }

  return {
    shutdown,
    installSignalHandlers,
    isShuttingDown: () => shuttingDown,
  };
}

module.exports = {
  DEFAULT_MONGO_OPTIONS,
  ENV_MONGO_TIMEOUTS,
  MAX_MONGO_OPTION,
  getMongoDriverOptions,
  computeReadiness,
  createShutdownManager,
};
