#!/usr/bin/env node
/**
 * Restore a backup created by scripts/backup-mongo.mjs.
 * WARNING: this replaces (deletes and re-inserts) every collection in the file.
 * Existing indexes are kept. Always test on a test database first.
 *
 * Usage:
 *   node scripts/restore-mongo.mjs --file backups/trip-dialed-backup-....json.gz --dry-run
 *   node scripts/restore-mongo.mjs --file backups/trip-dialed-backup-....json.gz --yes
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';
import { EJSON } from 'bson';
import { BACKUP_COLLECTIONS, dbNameFromUri } from './backup-mongo.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: false });

const ALLOWED_COLLECTIONS = new Set(BACKUP_COLLECTIONS);

function arg(argv, name, fallback = '') {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return argv[i + 1] ?? fallback;
}

async function main(argv = process.argv, env = process.env) {
  const file = arg(argv, 'file', '');
  const dryRun = argv.includes('--dry-run');
  const confirmed = argv.includes('--yes');
  const allowEmptyUsers = argv.includes('--allow-empty');
  const uri = String(arg(argv, 'uri', env.MONGO_URI || env.MONGODB_URI || '')).trim();
  const dbName = String(arg(argv, 'db', env.MONGO_DB || dbNameFromUri(uri) || 'trip-planner')).trim() || 'trip-planner';

  if (!file) {
    console.error('Missing --file <backup.json.gz>.');
    process.exit(2);
  }
  if (!uri) {
    console.error('Missing MongoDB URI. Set MONGO_URI or pass --uri.');
    process.exit(2);
  }

  let parsed;
  try {
    const buf = fs.readFileSync(path.resolve(file));
    const text = file.endsWith('.gz') ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
    parsed = EJSON.parse(text, { relaxed: false });
    if (!parsed || typeof parsed !== 'object' || !parsed.collections || typeof parsed.collections !== 'object') {
      throw new Error('INVALID_BACKUP_FILE');
    }
    for (const name of Object.keys(parsed.collections)) {
      if (!ALLOWED_COLLECTIONS.has(name) || !Array.isArray(parsed.collections[name])) {
        throw new Error(`INVALID_COLLECTION:${name}`);
      }
    }
    const users = parsed.collections.users;
    if ((!Array.isArray(users) || users.length === 0) && !allowEmptyUsers) {
      throw new Error('BACKUP_HAS_NO_USERS: refusing to restore a backup without users (pass --allow-empty to override)');
    }
  } catch (err) {
    console.error(`[restore] failed to read backup: ${err?.message || err}`);
    process.exit(1);
  }

  const names = Object.keys(parsed.collections);
  const total = names.reduce((sum, n) => sum + parsed.collections[n].length, 0);
  console.log(`[restore] backup exportedAt=${parsed.exportedAt || '?'} database=${parsed.database || '?'} collections=${names.length} docs=${total}`);

  if (!dryRun && !confirmed) {
    console.error('Refusing to restore without --yes (this deletes existing data in those collections). Use --dry-run to preview.');
    process.exit(2);
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db(dbName);
    for (const name of names) {
      const docs = parsed.collections[name];
      const existing = await db.collection(name).countDocuments();
      if (dryRun) {
        console.log(`  [dry-run] ${name}: replace ${existing} with ${docs.length} docs`);
        continue;
      }
      await db.collection(name).deleteMany({});
      if (docs.length) await db.collection(name).insertMany(docs, { ordered: false });
      console.log(`  ${name}: restored ${docs.length} docs`);
    }
    console.log(`[restore] ${dryRun ? 'dry-run ' : ''}done database=${dbName}`);
  } catch (err) {
    console.error(`[restore] failed: ${err?.message || err}`);
    process.exitCode = 1;
  } finally {
    await client.close().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
