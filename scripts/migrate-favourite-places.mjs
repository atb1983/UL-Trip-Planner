#!/usr/bin/env node
/**
 * scripts/migrate-favourite-places.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * One-pass consolidation of the two favourite-place stores into the canonical
 * `favourite_places` collection.
 *
 * WHY. The server grew two stores for one domain:
 *
 *   • `favourite_places` — the RPC handler's collection (British spelling),
 *     written by FavouritesPanel (`saveFavouritePlace`/`deleteFavouritePlace`)
 *     and keyed by a client `id`;
 *   • `favorite_places` — the repository's collection (American spelling),
 *     written by the dialogs (`getFavoritePlaces`,
 *     `addFavoritePlaceEnriched`, `saveMultipleFavoritePlaces`, by-name
 *     update/delete) and keyed by `name`.
 *
 * Both carried a unique `(userId, name)` index, so a place added in one surface
 * was invisible in the other — two answers to "what are my favourite places".
 * The code now reads and writes `favourite_places` only; this script copies the
 * LEGACY rows in without deleting either side.
 *
 * MERGE RULES (the whole contract, and the reason it is safe to re-run):
 *   • same `(userId, name)` on both sides → ONE canonical row. Fields the
 *     canonical row already has are kept byte-identical; empty/missing fields
 *     are filled from the legacy row. Nothing is ever overwritten with data
 *     that already exists.
 *   • legacy-only row → inserted into canonical with an `id` (kept if the row
 *     had one and it is free, generated otherwise) so the id-keyed RPC methods
 *     can address it.
 *   • canonical-only row → untouched.
 *   • timestamps are normalised to Date objects on the canonical copy
 *     (the legacy side stored ISO strings), so one collection sorts one way.
 *   • rows without `userId`/`name` are skipped and REPORTED, never silently
 *     dropped.
 *   • the legacy collection is READ-ONLY here: it stays as the recovery copy
 *     until it is dropped deliberately, after this script's `--verify` is
 *     clean.
 *
 * SAFETY:
 *   • DRY RUN BY DEFAULT — prints what it would do and writes nothing.
 *     `--apply` performs the writes (bulk, unordered — ops are independent).
 *   • `--verify` re-reads both sides and exits non-zero when any legacy row has
 *     no canonical twin. That is the post-migration gate before dropping the
 *     legacy collection.
 *   • `--drop-legacy` is the CONTRACT step. It runs the verify pass first and
 *     refuses to drop unless it is clean (0 unmatched, 0 malformed), so the
 *     collection can never be dropped while a row has no canonical twin. It is
 *     a dry run unless `--apply` is also passed.
 *   • Idempotent: a second run inserts nothing and reports 0 changes. Dropping
 *     a collection that is already gone is a reported no-op, not an error.
 *   • No secrets, names or user ids are printed — counts only (AGENTS §4.5).
 *
 * DEPLOY ORDER (expand/contract): run `--apply` BEFORE deploying the
 * repository change (nothing is lost while the old code still runs), then run
 * it again after deploy to catch rows the old code wrote in between; the
 * second run is a cheap no-op except for those rows. Rollback = revert the
 * code: the legacy collection was never modified, so the old store still has
 * everything.
 *
 * Usage:
 *   node scripts/migrate-favourite-places.mjs                 # dry run
 *   node scripts/migrate-favourite-places.mjs --apply         # migrate
 *   node scripts/migrate-favourite-places.mjs --verify       # post-check (exit 1 on gaps)
 *   node scripts/migrate-favourite-places.mjs --drop-legacy  # contract: verify, then say what it would drop
 *   node scripts/migrate-favourite-places.mjs --drop-legacy --apply   # contract: drop the collection
 *   node scripts/migrate-favourite-places.mjs --apply --limit=100
 *
 * AFTER THE DROP: the collection no longer exists, so nothing may name it. This
 * is already true in the tree — `server/mongo-indexes.js` has no
 * `favorite_places` index, and `server/account-deletion.js` (which the export
 * route reads as its manifest) has no entry. A code rollback to a pre-drop
 * build therefore needs the backup, not the dropped collection.
 */

import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  COLLECTION as CANONICAL_COLLECTION,
  generatePlaceId,
} from '../src/repositories/FavoritePlacesRepository.mjs';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The read-only migration source. Exported for tests + docs. */
export const LEGACY_COLLECTION = 'favorite_places';
export { CANONICAL_COLLECTION };

/** Fields the merge must never rewrite on the canonical side. */
const IDENTITY_FIELDS = new Set(['_id', 'userId', 'name']);

/**
 * Treat undefined/null/'' and empty arrays/plain objects as "no data" — the
 * merge only fills those. A Date, a number (including 0) and `false` are data.
 */
export function isEmptyValue(value) {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object' && value.constructor === Object) return Object.keys(value).length === 0;
  return false;
}

/** Normalise a stored timestamp to a Date; undefined when absent/unparseable. */
export function toDate(value) {
  if (value === undefined || value === null || value === '') return undefined;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/**
 * The whole decision for one legacy row, pure: what to insert or which fields
 * to fill, or why to skip. The runner writes exactly this, so a dry run and an
 * apply cannot disagree.
 *
 * `takenIds` is the set of ids already present in canonical for this user;
 * a legacy id that is already taken (by a DIFFERENT row) is replaced with a
 * generated one rather than allowed to create two rows under one id.
 */
export function planLegacyRow(legacy, canonical, options = {}) {
  const generateId = options.generateId || generatePlaceId;
  const takenIds = options.takenIds instanceof Set ? options.takenIds : new Set();

  const userId = legacy && legacy.userId;
  const name = legacy && legacy.name;
  if (userId === undefined || userId === null || isEmptyValue(name)) {
    return { action: 'skip', reason: 'missing userId or name' };
  }

  // The legacy copy, minus Mongo's _id (canonical keeps its own identity).
  const copy = {};
  for (const [key, value] of Object.entries(legacy)) {
    if (key === '_id') continue;
    copy[key] = value;
  }
  const createdAt = toDate(legacy.createdAt);
  const updatedAt = toDate(legacy.updatedAt);
  if (createdAt) copy.createdAt = createdAt; else delete copy.createdAt;
  if (updatedAt) copy.updatedAt = updatedAt; else delete copy.updatedAt;

  if (!canonical) {
    let id = legacy.id;
    if (isEmptyValue(id) || takenIds.has(String(id))) id = generateId();
    copy.id = String(id);
    return { action: 'insert', doc: copy, id: copy.id };
  }

  // Merge: fill only what canonical does not already have.
  const set = {};
  for (const [key, value] of Object.entries(copy)) {
    if (IDENTITY_FIELDS.has(key)) continue;
    if (isEmptyValue(canonical[key]) && !isEmptyValue(value)) set[key] = value;
  }
  // One collection sorts one way: keep the canonical copy's timestamps Date
  // typed even if a pre-consolidation string is sitting there.
  if (createdAt && !(canonical.createdAt instanceof Date)) set.createdAt = createdAt;
  if (updatedAt && !(canonical.updatedAt instanceof Date)) set.updatedAt = updatedAt;
  // Every canonical row must be addressable by the id-keyed RPC methods.
  if (isEmptyValue(canonical.id)) {
    const candidate = !isEmptyValue(copy.id) && !takenIds.has(String(copy.id)) ? String(copy.id) : generateId();
    set.id = candidate;
  }

  if (Object.keys(set).length === 0) return { action: 'unchanged' };
  return { action: 'merge', set, id: set.id || canonical.id };
}

const rowKey = (userId, name) => String(userId) + '\u0000' + String(name);

/**
 * Walk every legacy row and merge it forward. Reads only; writes only when
 * `apply` is true. Exported so the test can drive it with a fake db.
 */
export async function migrateFavouritePlaces({ db, apply = false, limit = 0, generateId } = {}) {
  if (!db || typeof db.collection !== 'function') throw new Error('migrateFavouritePlaces requires a db.');
  const legacy = db.collection(LEGACY_COLLECTION);
  const canonical = db.collection(CANONICAL_COLLECTION);
  const summary = { scanned: 0, inserted: 0, merged: 0, unchanged: 0, skipped: 0, written: 0, malformed: 0 };

  const keyCache = new Map();      // (userId,name) → canonical doc seen this run
  const idCache = new Map();       // userId → Set of canonical ids

  async function takenIdsFor(userId) {
    if (!idCache.has(userId)) {
      const docs = await canonical.find({ userId }).project({ id: 1 }).toArray();
      idCache.set(userId, new Set(docs.map((d) => d.id).filter((id) => !isEmptyValue(id)).map(String)));
    }
    return idCache.get(userId);
  }

  const ops = [];
  for await (const row of legacy.find({})) {
    summary.scanned += 1;
    if (isEmptyValue(row.userId) || isEmptyValue(row.name)) { summary.skipped += 1; summary.malformed += 1; continue; }

    const key = rowKey(row.userId, row.name);
    let target = keyCache.get(key);
    if (target === undefined) {
      target = await canonical.findOne({ userId: row.userId, name: row.name });
      keyCache.set(key, target || null);
    }
    const taken = await takenIdsFor(row.userId);
    const plan = planLegacyRow(row, target, { generateId, takenIds: taken });
    if (plan.action === 'skip') { summary.skipped += 1; continue; }
    if (plan.action === 'unchanged') { summary.unchanged += 1; continue; }
    if (plan.action === 'insert') {
      summary.inserted += 1;
      keyCache.set(key, plan.doc);
      taken.add(String(plan.id));
      if (apply) ops.push({ insertOne: { document: plan.doc } });
    } else {
      summary.merged += 1;
      const current = target || {};
      keyCache.set(key, { ...current, ...plan.set });
      if (plan.set.id) taken.add(String(plan.set.id));
      if (apply) ops.push({ updateOne: { filter: { userId: row.userId, name: row.name }, update: { $set: plan.set } } });
    }
    if (limit && summary.inserted + summary.merged >= limit) break;
  }

  if (apply && ops.length) {
    // Unordered: every op targets a distinct (userId,name), so one failure must
    // not stop the rest; the error still propagates and the run is re-runnable.
    const res = await canonical.bulkWrite(ops, { ordered: false });
    summary.written = (res.insertedCount || 0) + (res.modifiedCount || 0) + (res.upsertedCount || 0);
  }
  return summary;
}

/**
 * The post-migration verification pass: every legacy row must have a canonical
 * twin at the same `(userId, name)`. `unmatched`/`malformed` must both be 0
 * before the legacy collection is dropped.
 */
export async function verifyFavouritePlaces({ db } = {}) {
  if (!db || typeof db.collection !== 'function') throw new Error('verifyFavouritePlaces requires a db.');
  const legacy = db.collection(LEGACY_COLLECTION);
  const canonical = db.collection(CANONICAL_COLLECTION);
  const result = { legacy: 0, canonical: 0, unmatched: 0, malformed: 0 };
  for await (const row of legacy.find({})) {
    result.legacy += 1;
    if (isEmptyValue(row.userId) || isEmptyValue(row.name)) { result.malformed += 1; continue; }
    const twin = await canonical.findOne({ userId: row.userId, name: row.name });
    if (!twin) result.unmatched += 1;
  }
  result.canonical = await canonical.countDocuments({});
  return result;
}

/**
 * The contract step: drop the legacy collection, but only after the verify
 * pass is clean. Exported so the test can drive it with a fake db.
 *
 * Returns `{ dropped, alreadyAbsent }` plus the verify counts. `apply` gates the
 * actual `drop()` so the default is a dry run; when the collection does not
 * exist the call is a no-op either way.
 */
export async function dropLegacyCollection({ db, apply = false } = {}) {
  if (!db || typeof db.collection !== 'function') throw new Error('dropLegacyCollection requires a db.');
  const check = await verifyFavouritePlaces({ db });
  if (check.unmatched || check.malformed) {
    throw new Error(
      `refusing to drop ${LEGACY_COLLECTION}: ${check.unmatched} legacy row(s) lack a canonical twin, `
      + `${check.malformed} malformed — run --apply and re-verify first.`
    );
  }
  let exists = true;
  if (typeof db.listCollections === 'function') {
    exists = (await db.listCollections({ name: LEGACY_COLLECTION }).toArray()).length > 0;
  }
  if (!exists) return { ...check, dropped: false, alreadyAbsent: true };
  if (!apply) return { ...check, dropped: false, alreadyAbsent: false };
  await db.collection(LEGACY_COLLECTION).drop();
  return { ...check, dropped: true, alreadyAbsent: false };
}

function report(label, counts) {
  const parts = Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(`  ${label}: ${parts}`);
}

export async function runConnection() {
  const config = require(join(ROOT, 'server', 'env-contract.js')).getRuntimeConfig(process.env);
  if (!config || !config.mongoUri) {
    throw new Error('MONGO_URI is not configured — refusing to run (see .env.example).');
  }
  const mongoose = require('mongoose');
  await mongoose.connect(config.mongoUri, { dbName: config.mongoDb || 'trip-planner' });
  return {
    db: mongoose.connection.db,
    async close() { await mongoose.disconnect(); },
  };
}

async function main() {
  const argv = process.argv.slice(2);
  const apply = argv.includes('--apply');
  const verify = argv.includes('--verify');
  const dropLegacy = argv.includes('--drop-legacy');
  const limitArg = argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.split('=')[1]) || 0 : 0;

  if (verify && dropLegacy) {
    console.error('[migrate-favourite-places] FAILED: pass --verify OR --drop-legacy, not both.');
    process.exit(1);
  }

  const connection = await runConnection();
  try {
    if (dropLegacy) {
      const result = await dropLegacyCollection({ db: connection.db, apply });
      console.log('[migrate-favourite-places] CONTRACT — drop ' + LEGACY_COLLECTION
        + (apply ? '' : ' (dry run; pass --apply to drop)'));
      report('legacy', { rows: result.legacy, unmatched: result.unmatched, malformed: result.malformed });
      report('canonical', { rows: result.canonical });
      if (result.alreadyAbsent) {
        console.log('[migrate-favourite-places] OK — ' + LEGACY_COLLECTION + ' is already gone (no-op)');
      } else if (result.dropped) {
        console.log('[migrate-favourite-places] OK — ' + LEGACY_COLLECTION + ' dropped; canonical ' + CANONICAL_COLLECTION + ' is the one store');
      } else {
        console.log('[migrate-favourite-places] OK — verify clean; would drop ' + LEGACY_COLLECTION);
      }
      return;
    }
    if (verify) {
      const result = await verifyFavouritePlaces({ db: connection.db });
      console.log('[migrate-favourite-places] VERIFY — legacy rows vs canonical twins');
      report('legacy', { rows: result.legacy, unmatched: result.unmatched, malformed: result.malformed });
      report('canonical', { rows: result.canonical });
      if (result.unmatched || result.malformed) {
        console.error('[migrate-favourite-places] FAILED — rows without a canonical twin; run --apply and re-check.');
        process.exit(1);
      }
      console.log('[migrate-favourite-places] OK — every legacy row has a canonical twin');
      return;
    }
    console.log('[migrate-favourite-places] ' + (apply ? 'APPLYING' : 'DRY RUN (pass --apply to write)')
      + ' — merging ' + LEGACY_COLLECTION + ' into ' + CANONICAL_COLLECTION);
    const summary = await migrateFavouritePlaces({ db: connection.db, apply, limit });
    report('legacy rows', {
      scanned: summary.scanned, insert: summary.inserted, merge: summary.merged,
      unchanged: summary.unchanged, skipped: summary.skipped, written: summary.written,
    });
    console.log('[migrate-favourite-places] done' + (apply ? '' : ' — nothing was written'));
  } finally {
    await connection.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    // Never echo the connection string or document contents.
    console.error('[migrate-favourite-places] FAILED: ' + (err && err.message ? err.message : String(err)));
    process.exit(1);
  });
}
