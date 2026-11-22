#!/usr/bin/env node
/**
 * scripts/migrate-gear-vocabulary.mjs
 * ─────────────────────────────────────────────────────────────────────────────
 * One-pass migration for the gear vocabulary changes that moved a STORED
 * VALUE (user requests: "this should be renamed to 'Static' layer. we need to
 * rename it anywhere else we still show Camp Layer"; "Backpack has its own
 * category called Backpack … remove the Essentials > Backpack subcategory";
 * "in the gear checklist some elements aren't shown in their right sections …
 * i.e. sunscreen"):
 *
 *   1. `Clothing 🧥>Camp Layer` → `Clothing 🧥>Static`  (the subcategory value)
 *   2. `Essentials 🧭>Pack`     → category `Backpack 🎒` (the backpack's home)
 *   3. `Clothing 🧥>Sun Protection` → `Essentials 🧭>Sun Protection` (the
 *      MISPAIRED pair — a category whose stored subcategory belongs to exactly
 *      one other category, so the stored value is made to say what every
 *      surface already resolved it to)
 *
 * WHY A SCRIPT: both tokens are user DATA, not captions. They are written onto
 * every gear item saved before the change, and they live in two server stores:
 *
 *   • `gear_items` — one document per user gear item; `subcategory` a string
 *     (';'-joined) or an array of 'Parent>Sub' tokens, `category` a string.
 *   • `sheets`     — the Master Gear sheet mirror (`category: 'Master Gear'`),
 *     a `rows` array-of-arrays whose `category`/`subcategory` COLUMNS hold the
 *     same tokens. An item add/edit writes both, so a migration that touched
 *     only one of them would drift the mirror on the next upsert.
 *
 * The rules are NOT duplicated here. All three come from
 * `src/services/GearTaxonomy.mjs` — `SUBCATEGORY_ALIASES`/`normalizeSubcategory`
 * for the rename, `BACKPACK`/`isBackpackSubcategory`/`resolveCategory` for the
 * relocation and `correctedCategoryPair` (the write side of `resolveCategory`)
 * for the pair — the same functions the browser reads at every display seam,
 * the gear edit dialog and the client's own one-pass heal
 * (`src/stores/appDataStore.mjs` `healGearSubcategories` +
 * `healGearCategories`). One owner, so the server and the browser cannot
 * disagree about what the migration means.
 *
 * Safety:
 *   • DRY RUN BY DEFAULT — prints what it would change and writes nothing.
 *     `--apply` performs the writes.
 *   • Only values the taxonomy actually owns are rewritten. A subcategory the
 *     alias table does not know, an item that is not a backpack, and a pair
 *     whose owner is ambiguous ('Bottoms' is a sub of BOTH Clothing and Sleep)
 *     are left byte-identical (a 'Dog Pack' and a 'Pack Liner' are NOT
 *     backpacks).
 *   • `--only=gear_items|sheets` narrows the run; `--limit=N` caps rows touched
 *     per collection (for a staged rollout).
 *   • No secrets or user ids are printed — counts only (AGENTS.md §4.5).
 *
 * Usage:
 *   node scripts/migrate-gear-vocabulary.mjs              # dry run
 *   node scripts/migrate-gear-vocabulary.mjs --apply      # migrate
 *   node scripts/migrate-gear-vocabulary.mjs --apply --only=sheets
 *
 * Rollback: every step is a pure value substitution with no schema change, and
 * the browser keeps reading BOTH forms (`SUBCATEGORY_ALIASES` + the backpack
 * resolution), so a half-migrated database is a supported state, not a broken
 * one.
 */

import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GearTaxonomy } from '../src/services/GearTaxonomy.mjs';

const require = createRequire(import.meta.url);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The one token editor: canonicalize a subcategory token, or return it
 *  untouched when the alias table does not own it. Exported for the test. */
export function migrateSubcategoryToken(token) {
  const raw = String(token == null ? '' : token);
  if (!raw.trim()) return raw;
  const canon = GearTaxonomy.normalizeSubcategory(raw);
  return canon == null ? raw : canon;
}

/** Shape-preserving migration of a stored subcategory field (string, array,
 *  or empty) — mirrors `GearTaxonomy.normalizeSubcategoryValue`. Exported for
 *  the test: a migration that changed the SHAPE would corrupt the mirror. */
export function migrateSubcategoryValue(value) {
  if (Array.isArray(value)) {
    const out = value.map((t) => migrateSubcategoryToken(t)).filter((t) => String(t).trim());
    return out;
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split(';')
      .map((t) => migrateSubcategoryToken(t))
      .filter((t) => String(t).trim())
      .join(';');
  }
  return value;
}

/**
 * Every vocabulary step applied to ONE item's stored fields (an item doc, or a
 * sheet row's {category, subcategory} pair). Returns the changed fields, or
 * null when the item is already canonical — the dry run reports on this and the
 * apply path writes exactly it, so what is printed is what is written.
 *
 * Exported for the test: this is the function whose mistakes would rewrite a
 * user's gear library, so it is pinned against a table of cases.
 */
export function migrateItemFields(item) {
  if (!item || typeof item !== 'object') return null;

  // (1) the renamed subcategory value, (2) the backpack's category, then (3)
  // the mispaired pair — in this order, because each step decides from the
  // tokens the previous one produced (the relocation judges the POST-rename
  // sub, the pair judges the POST-relocation category).
  let cat = item.category;
  let sub = migrateSubcategoryValue(item.subcategory);

  const isBackpack = GearTaxonomy.resolveCategory({
    category: cat,
    subcategory: sub,
    isBackpack: item.isBackpack === true,
  }) === GearTaxonomy.BACKPACK.key;
  if (isBackpack && cat !== GearTaxonomy.BACKPACK.storageId) {
    cat = GearTaxonomy.BACKPACK.storageId;
    // 'Pack' under a Backpack category is the redundancy being removed; any
    // other token the item carries is kept (it is not what this step is about).
    if (GearTaxonomy.isBackpackSubcategory(sub)) sub = '';
  }

  // (3) The mispaired category/subcategory — `correctedCategoryPair` is the
  // WRITE side of `resolveCategory`, the rule the pack groups from and the
  // client heal rewrites with. It owns exactly one correction: a canonical
  // category whose stored subcategory names a canonical sub of ONE other
  // category (the `Clothing 🧥>Sun Protection` row a create with a sub but no
  // category used to produce). Running it LAST means the decision reads the
  // same tokens the browser's own heal reads.
  //
  // BOTH fields must be present. A correction RE-PARENTS the sub under the
  // owning category, so with a blank category the taxonomy would resolve from
  // the sub ALONE — and the Master Gear mirror may not even carry a category
  // column to write the new parent back into. That is a fabricated category,
  // not a correction, so it is declined here.
  if (cat != null && String(cat).trim() && sub != null && String(sub).trim()) {
    const corrected = GearTaxonomy.correctedCategoryPair({ category: cat, subcategory: sub });
    if (corrected) {
      cat = corrected.category;
      sub = corrected.subcategory;
    }
  }

  // (4) The ACTIVITY vocabulary is closed (GearKit: walk / hiking / cycling /
  // running). A stored 'camping'/'climbing' tag is a word a file imported, not
  // an activity the app can chip, colour or filter — the closet and the
  // optimizer both drop it on screen, so the stored value must stop growing it
  // back (user request 2026-11-22: "strip the non-canonical camping and
  // climbing activity tags from already-stored gear rows").
  const acts = item.bestForActivity == null
    ? undefined
    : GearTaxonomy.normalizeActivityValue(item.bestForActivity);

  const next = {};
  if (cat !== item.category) next.category = cat;
  if (JSON.stringify(sub) !== JSON.stringify(item.subcategory)) next.subcategory = sub;
  if (acts !== undefined && JSON.stringify(acts) !== JSON.stringify(item.bestForActivity)) {
    next.bestForActivity = acts;
  }
  if (next.category === undefined && next.subcategory === undefined && next.bestForActivity === undefined) return null;
  return next;
}

function report(label, counts) {
  console.log(`  ${label}: scanned ${counts.scanned}, ${counts.legacy} need the migration`
    + (counts.changed === undefined ? '' : `, ${counts.changed} written`));
}

export async function runMigration({ apply = false, only = null, limit = 0 } = {}) {
  const config = require(join(ROOT, 'server', 'env-contract.js')).getRuntimeConfig(process.env);
  if (!config || !config.mongoUri) {
    throw new Error('MONGO_URI is not configured — refusing to run (see .env.example).');
  }
  const mongoose = require('mongoose');
  await mongoose.connect(config.mongoUri, { dbName: config.mongoDb || 'trip-planner' });
  const db = mongoose.connection.db;
  const summary = { gear_items: null, sheets: null };
  try {
    if (!only || only === 'gear_items') {
      const coll = db.collection('gear_items');
      const cursor = coll.find({});
      const counts = { scanned: 0, legacy: 0, changed: 0 };
      const ops = [];
      for await (const doc of cursor) {
        counts.scanned += 1;
        const fields = migrateItemFields(doc);
        if (!fields) continue;
        counts.legacy += 1;
        if (apply) ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: fields } } });
        else counts.changed += 1;
        if (limit && counts.legacy >= limit) break;
      }
      if (apply && ops.length) {
        const res = await coll.bulkWrite(ops, { ordered: false });
        counts.changed = res.modifiedCount || 0;
      }
      summary.gear_items = counts;
    }

    if (!only || only === 'sheets') {
      const coll = db.collection('sheets');
      const cursor = coll.find({ category: 'Master Gear' });
      const counts = { scanned: 0, legacy: 0, changed: 0 };
      let docsTouched = 0;
      for await (const doc of cursor) {
        counts.scanned += 1;
        const rows = Array.isArray(doc.rows) ? doc.rows : null;
        if (!rows || rows.length < 2) continue;
        const headers = rows[0].map((h) => String(h == null ? '' : h).toLowerCase().trim());
        const catIdx = headers.indexOf('category');
        const subIdx = headers.indexOf('subcategory');
        if (catIdx < 0 && subIdx < 0) continue;
        let legacyRows = 0;
        const nextRows = rows.map((row, r) => {
          if (r === 0 || !Array.isArray(row)) return row;
          const pair = { category: catIdx < 0 ? '' : row[catIdx], subcategory: subIdx < 0 ? '' : row[subIdx] };
          const fields = migrateItemFields(pair);
          if (!fields) return row;
          legacyRows += 1;
          const copy = row.slice();
          if (fields.category !== undefined && catIdx >= 0) copy[catIdx] = fields.category;
          if (fields.subcategory !== undefined && subIdx >= 0) copy[subIdx] = fields.subcategory;
          return copy;
        });
        if (!legacyRows) continue;
        counts.legacy += legacyRows;
        counts.changed += legacyRows;
        if (apply) {
          await coll.updateOne({ _id: doc._id }, { $set: { rows: nextRows } });
          docsTouched += 1;
        }
        if (limit && counts.legacy >= limit) break;
      }
      summary.sheets = counts;
      summary.sheetsDocsTouched = docsTouched;
    }
  } finally {
    await mongoose.disconnect();
  }
  return summary;
}

async function main() {
  const argv = process.argv.slice(2);
  const apply = argv.includes('--apply');
  const onlyArg = argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.split('=')[1] : null;
  const limitArg = argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number(limitArg.split('=')[1]) || 0 : 0;
  if (only && only !== 'gear_items' && only !== 'sheets') {
    console.error('--only must be gear_items or sheets');
    process.exit(2);
  }
  console.log('[migrate-gear-vocabulary] ' + (apply ? 'APPLYING' : 'DRY RUN (pass --apply to write)')
    + ' — Camp Layer → Static, Essentials>Pack → the Backpack category,'
    + ' mispaired category/subcategory → the owning category');
  const summary = await runMigration({ apply, only, limit });
  if (summary.gear_items) report('gear_items', summary.gear_items);
  if (summary.sheets) report('sheets (Master Gear)', summary.sheets);
  console.log('[migrate-gear-vocabulary] done' + (apply ? '' : ' — nothing was written'));
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    // Never echo the connection string or document contents.
    console.error('[migrate-gear-vocabulary] FAILED: ' + (err && err.message ? err.message : String(err)));
    process.exit(1);
  });
}
