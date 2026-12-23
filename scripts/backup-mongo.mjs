#!/usr/bin/env node
/**
 * Full backup of the Trip Dialed application database. Output is EJSON (keeps
 * Date/ObjectId types) compressed with gzip. Contains user documents and
 * password hashes so a restore is complete — never commit or share backups.
 *
 * Usage:
 *   node scripts/backup-mongo.mjs [--out backups] [--db trip-planner] [--uri "$MONGO_URI"]
 *
 * URI falls back to MONGO_URI, MONGODB_URI, then .env.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';
import { EJSON } from 'bson';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: false });

// Ephemeral collections are excluded on purpose: sessions and device push
// tokens are not application data and should not be restored across deploys.
// `rate_limits` is derived state and is never backed up.
export const BACKUP_COLLECTIONS = [
  'users',
  'gear_items',
  'gear_logic_rules',
  'sheets',
  'favourite_places',
  'planned_trips',
  'saved_routes',
  'sync_revisions',
  'poi_places',
  'mission_states',
  'crew_members',
  'trip_logs',
  'trips',
  'trip_drafts',
  'feedbacks',
  'locationshares',
];

export function dbNameFromUri(value) {
  try {
    return decodeURIComponent(new URL(value).pathname.replace(/^\/+/, '').split('/')[0] || '');
  } catch {
    return '';
  }
}

function arg(argv, name, fallback = '') {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return argv[i + 1] ?? fallback;
}

async function main(argv = process.argv, env = process.env) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const allowEmpty = argv.includes('--allow-empty');
  const outDir = path.resolve(arg(argv, 'out', 'backups'));
  const outFile = path.resolve(arg(argv, 'file', path.join(outDir, `trip-dialed-backup-${stamp}.json.gz`)));
  const uri = String(arg(argv, 'uri', env.MONGO_URI || env.MONGODB_URI || '')).trim();
  const dbName = String(arg(argv, 'db', env.MONGO_DB || dbNameFromUri(uri) || 'trip-planner')).trim() || 'trip-planner';

  if (!uri) {
    console.error('Missing MongoDB URI. Set MONGO_URI or pass --uri.');
    process.exit(2);
  }

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
  try {
    await client.connect();
    const db = client.db(dbName);
    const out = {
      app: 'trip-dialed',
      format: 'ejson',
      exportedAt: new Date().toISOString(),
      database: dbName,
      collections: {},
    };
    const counts = {};
    for (const name of BACKUP_COLLECTIONS) {
      const docs = await db.collection(name).find({}).toArray();
      out.collections[name] = docs;
      counts[name] = docs.length;
    }
    const totalDocs = Object.values(counts).reduce((a, b) => a + b, 0);
    if (totalDocs === 0 && !allowEmpty) {
      const existing = await db.listCollections().toArray().catch(() => []);
      const names = existing.map((c) => c.name).join(', ') || '(none)';
      throw new Error(
        `EMPTY_BACKUP: no documents found in database ${dbName}. `
        + `Collections present: ${names}. Check --db / MONGO_DB or pass --allow-empty.`
      );
    }
    const text = EJSON.stringify(out, undefined, 0, { relaxed: false });
    const gz = zlib.gzipSync(Buffer.from(text, 'utf8'), { level: 9 });
    fs.mkdirSync(path.dirname(outFile), { recursive: true, mode: 0o700 });
    fs.writeFileSync(outFile, gz, { mode: 0o600 });
    try { fs.chmodSync(outFile, 0o600); } catch { /* best effort on non-POSIX */ }
    console.log(`[backup] database=${dbName} docs=${totalDocs} size=${gz.length}B file=${outFile}`);
    for (const [name, count] of Object.entries(counts)) console.log(`  ${name}: ${count}`);
  } catch (err) {
    console.error(`[backup] failed: ${err?.message || err}`);
    process.exitCode = 1;
  } finally {
    await client.close().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
