'use strict';

/**
 * PR-R2.1 database composition contract.
 * No Mongo server is required: the test pins the actual connect call options
 * through an injected seam and the runtime-config-to-session-store handoff.
 */

const assert = require('node:assert/strict');
const { buildMongooseConnectionOptions, connectDatabase } = require('./database.mjs');
const { setupMiddleware } = require('./middleware.mjs');
const { getRuntimeConfig } = require('../env-contract');

(async () => {
  const runtimeConfig = getRuntimeConfig({
    NODE_ENV: 'development',
    MONGO_URI: 'mongodb://127.0.0.1:27017/from-uri',
  });

  const mongooseOptions = buildMongooseConnectionOptions(runtimeConfig.mongoDb, {});
  assert.equal(runtimeConfig.mongoDb, 'from-uri');
  assert.equal(mongooseOptions.dbName, runtimeConfig.mongoDb);

  const fakeDb = { collection() {} };
  const nativeClient = {
    db(name) {
      assert.equal(name, 'admin');
      return { command: async ({ ping }) => assert.equal(ping, 1) };
    },
  };
  const fakeConnection = {
    readyState: 1,
    getClient: () => nativeClient,
    db: fakeDb,
  };
  let connectCall;
  let resolvedClient;
  const connected = await connectDatabase(
    runtimeConfig.mongoUri,
    runtimeConfig.mongoDb,
    {},
    (client) => { resolvedClient = client; },
    {
      connection: fakeConnection,
      connect: async (uri, options) => {
        connectCall = { uri, options };
      },
      ensureIndexes: async (db) => {
        assert.equal(db, fakeDb);
        return { created: [], failed: [] };
      },
    },
  );
  assert.equal(connectCall.uri, runtimeConfig.mongoUri);
  assert.equal(connectCall.options.dbName, runtimeConfig.mongoDb);
  assert.equal(resolvedClient, nativeClient);
  assert.equal(connected.db, fakeDb);
  assert.equal(connected.dbName, runtimeConfig.mongoDb);

  const registrations = [];
  const fakeApp = {
    set() {},
    use(...args) { registrations.push(args); },
    post(...args) { registrations.push(args); },
    get(...args) { registrations.push(args); },
  };
  const fakePassport = {
    initialize() { return () => {}; },
    session() { return () => {}; },
  };
  let storeOptions;
  setupMiddleware(fakeApp, {
    ...runtimeConfig,
    production: false,
  }, Promise.resolve({}), fakePassport, {
    env: { NODE_ENV: 'development' },
    mongoStoreFactory(options) {
      storeOptions = options;
      return { kind: 'fake-store' };
    },
    sessionFactory() { return () => {}; },
  });

  assert.equal(storeOptions.dbName, runtimeConfig.mongoDb);
  assert.equal(storeOptions.dbName, connectCall.options.dbName);

  const explicit = getRuntimeConfig({
    NODE_ENV: 'development',
    MONGO_URI: 'mongodb://127.0.0.1:27017/from-uri',
    MONGO_DB: 'explicit-db',
  });
  assert.equal(buildMongooseConnectionOptions(explicit.mongoDb, {}).dbName, 'explicit-db');

  console.log('database.tests.js: all assertions passed');
})().catch((error) => {
  console.error('database.tests.js FAILED:', error);
  process.exitCode = 1;
});
