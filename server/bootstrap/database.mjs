import mongoose from 'mongoose';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { getMongoDriverOptions } = require('../db-lifecycle');
const { ensureIndexes } = require('../mongo-indexes');
const { bootLog } = require('../../src/utils/BootLog.mjs');
import { watchDatabaseAvailability } from '../db-availability.mjs';

export function buildMongooseConnectionOptions(dbName, env) {
  return { dbName: dbName || 'trip-planner', ...getMongoDriverOptions(env) };
}

export async function connectDatabase(uri, dbNameFallback, env, resolveMongoClient, dependencies = {}) {
  // runtimeConfig.mongoDb is the canonical name shared by Mongoose and
  // MongoStore. It is derived once by env-contract from MONGO_DB or the URI.
  const dbName = dbNameFallback || 'trip-planner';
  const connection = dependencies.connection || mongoose.connection;
  const connect = dependencies.connect || ((connectionUri, options) => mongoose.connect(connectionUri, options));
  const ensureIndexesForConnection = dependencies.ensureIndexes || ensureIndexes;
  // Bound BEFORE connecting so a pool that dies mid-boot is already watched.
  // The request guards read this flag to tell "we lost the database" apart from
  // "you are not signed in" (server/db-availability.mjs).
  watchDatabaseAvailability(connection);

  bootLog('DB', 'Connecting to MongoDB (mongoose)...');
  await connect(uri, buildMongooseConnectionOptions(dbName, env));

  let attempts = 0;
  while (connection.readyState !== 1 && attempts < 50) {
    await new Promise(resolve => setTimeout(resolve, 100));
    attempts++;
  }

  if (connection.readyState !== 1) {
    throw new Error('Mongoose connection failed to reach ready state');
  }

  bootLog('DB', 'Mongoose connected to MongoDB');

  bootLog('DB', 'Pinging MongoDB deployment (admin.command ping)...');
  const nativeClient = connection.getClient();
  await nativeClient.db("admin").command({ ping: 1 });
  bootLog('DB', 'MongoDB ping successful — deployment is reachable');

  bootLog('DB', `Using database: "${dbName}"`);
  const db = connection.db;

  resolveMongoClient(nativeClient);
  bootLog('DB', 'Session store client bound to the single mongoose pool');

  const indexResult = await ensureIndexesForConnection(db);
  for (const failure of indexResult.failed) {
    console.error(`[INDEX] Failed to create index on ${failure.collection}: ${failure.error}`);
  }
  if (indexResult.failed.length > 0) {
    console.error(`[INDEX] ${indexResult.failed.length} index creation(s) failed — see lines above. Resolve before relying on uniqueness constraints.`);
  } else {
    bootLog('DB', `[INDEX] ${indexResult.created.length} indexes ensured at startup.`);
  }

  return { db, dbName };
}
