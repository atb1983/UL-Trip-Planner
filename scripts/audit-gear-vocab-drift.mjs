#!/usr/bin/env node
/**
 * scripts/audit-gear-vocab-drift.mjs
 * ---------------------------------------------------------------------------
 * Blocking gate: THE GEAR VOCABULARIES AGREE, OR THE BUILD IS RED.
 *
 * Four tables have to describe one taxonomy from different angles, and nothing
 * in the app forces them to:
 *
 *   1. `GearKit.SUGGEST`'s KEYS — the categories the recommendation engine
 *      files its gap-fill catalog under. A NOT-IN-CLOSET row inherits one as
 *      its category, so a key the taxonomy does not know is a row no surface
 *      can group, section or price.
 *   2. `GearKit.SUGGEST`'s `layer:` values and `GearPackCore.SUG_LAYER_MAP` —
 *      the engine publishes LAYER KEYS (`static`, `winter-fuel`, and the
 *      capitalised `Other`), and `SUG_LAYER_MAP` is the bridge that turns one
 *      into a row class (`static` → `insulation`, `Other` → `other`). A
 *      catalog row whose key the bridge cannot resolve produces a row with no
 *      layer at all.
 *   3. `GearPackCore.LAYER_CLS_SUB` — the SUBCATEGORY a layer class files
 *      under. It decides which SECTION a row lands in when it carries no stored
 *      subcategory (`_rowSub`), so a label naming nothing real is a row that
 *      buckets nowhere.
 *   4. `GearTaxonomy.CATEGORIES[key].subs` — the subcategories that exist. Not
 *      decoration: the optimizer builds one MATRIX COLUMN per sub and the pack
 *      renders one SECTION per sub, so a sub no layer class can reach is a
 *      column nothing can ever fill.
 *
 * They drift easily because each table is individually plausible and no import
 * connects them. Renaming a sub in the taxonomy leaves the layer map naming a
 * label that no longer exists; adding a layer class to the engine leaves rows
 * with nowhere to file; a catalog row typed with a category name instead of a
 * layer key resolves to nothing at all.
 *
 * WHAT IT MEASURES — six rules, all read from the LIVE modules (it imports
 * them, so it cannot go quietly blind behind a regex that stops matching):
 *
 *   V1  category parity       SUGGEST keys ⟷ GearTaxonomy category keys, both
 *                             directions.
 *   V2  label reality         every `LAYER_CLS_SUB` value is a real
 *                             subcategory, or the name of a category that has
 *                             NO subcategories — the bucket the optimizer
 *                             synthesises for exactly that case (`subs.length ?
 *                             subs : [name]`, GearOptimizerPanel `_buildCats`),
 *                             which is why `'Other'` is a legitimate label
 *                             rather than a category name typed into a sub slot.
 *   V3  class coverage        every declared layer class (Core `LAYERS`, GearKit
 *                             `LAYER_LABELS`) has a `LAYER_CLS_SUB` entry, and
 *                             every `LAYER_CLS_SUB` key is a class something
 *                             declares — so a layer role cannot be added without
 *                             saying where it files, and a mapping cannot file
 *                             under a fourth name for one role.
 *   V4  sub reachability      every taxonomy subcategory is nameable by some
 *                             `LAYER_CLS_SUB` value, except the documented
 *                             FILING_SUBS.
 *   V5  catalog layers        every `layer:` a SUGGEST row declares is a key
 *                             `SUG_LAYER_MAP` resolves — the bridge the pack
 *                             actually uses, not a hand-kept list.
 *   V6  one answer per class  `GP_LAYER_SUB` and `LAYER_CLS_SUB` are two copies
 *                             of one mapping; where they overlap they may not
 *                             disagree. Plus `SUG_LAYER_MAP` must resolve to
 *                             real `LAYERS` entries.
 *
 * ONE documented exception list, printed on every run so "the gate passed" is
 * never mistaken for "nothing is exempt": FILING_SUBS — subcategories that are
 * filing targets for stored rows rather than layer roles. `Hydration` is that
 * by GearTaxonomy's own note (plan-derived auto rows that classify into an
 * existing role). `Footprint` WAS one — a footprint classifies into the
 * groundsheet layer — until the subcategory was removed from the Shelter list
 * (user request); the NAME still resolves through `layerFor`, and already-saved
 * `Shelter ⛺>Footprint` rows migrate into `Groundsheet` through
 * GearTaxonomy's alias map. `Nutrition` WAS the other — same removal, Cook &
 * Hydration's list (user request: "remove nutrition") — and the same contract
 * holds: `layerFor` still answers `food` for the NAME and saved
 * `Cook & Hydration 🍳>Nutrition` rows migrate into `Food` via that same alias
 * map, so no reachability exemption is needed once the sub is gone. Adding an
 * entry is a design decision, so it is one visible line rather than a silent
 * widening.
 *
 * Exits 0 when the vocabularies agree, 1 with every drift listed when they do
 * not. `--json` prints the findings for other tooling.
 */
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');

export const SOURCES = Object.freeze({
  gearKit: 'src/services/GearKit.mjs',
  taxonomy: 'src/services/GearTaxonomy.mjs',
  core: 'src/views/widgets/GearPackCore.mjs',
});

/** Subcategories that exist as filing targets, not as layer roles. */
export const FILING_SUBS = Object.freeze([
  'Hydration', // GearTaxonomy: a FILING sub for plan-derived auto rows
  // GearTaxonomy: Clothing's catch-all (user request 2026-11-26). It files a
  // row no body-part name answers (underwear) without naming a layer of its
  // own: `layerFor` still classifies the row's real role from its NAME, so the
  // matrix column and the pack section are filled by the row itself.
  'Others',
  // Clothing's accessory split: both are filing targets of the ONE `acc` role
  // and `accessorySubForName` chooses between them by the item's name. Neither
  // has a layer class of its own (a beanie and a buff answer the same role).
  'Head', 'Neck',
  // Companion filings added per item type: a dog's food, water, first-aid and
  // coat are filed by name; the engine's only companion layer classes are
  // `dog` and `dog-sleep`.
  'Dog Clothing', 'Dog First Aid', 'Dog Food', 'Dog Hydration',
  // Essentials filings with no dedicated layer class: the row's name still
  // answers its role (`layerFor`), and no requirement ladder role owns these
  // words.
  'Documents', 'Emergency', 'Fire', 'Tools',
  // Other's catch-all filings: a chair, a pillow, a trash bag and an unfiled
  // Other item are filing targets, not requirement roles.
  'Any', 'Comfort', 'Waste',
]);

/**
 * The browser modules are imported, not parsed, so the gate reads what the app
 * reads. They only need a `window`/`document` at call time.
 */
async function loadVocabularies() {
  const noop = () => {};
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop };
  globalThis.document = {
    addEventListener: noop, removeEventListener: noop,
    documentElement: {}, body: { contains: () => true },
  };
  globalThis.TripDialedStorage = { get: () => null, set: noop, getItem: () => null, setItem: noop, removeItem: noop };
  const load = async (rel) => import(pathToFileURL(resolve(ROOT, rel)).href);
  const [gk, tx, core] = await Promise.all([
    load(SOURCES.gearKit), load(SOURCES.taxonomy), load(SOURCES.core),
  ]);
  const GearKit = gk.GearKit || gk.default;
  const GearTaxonomy = tx.GearTaxonomy || tx.default;
  if (!GearKit || !GearKit.SUGGEST) throw new Error('GearKit.SUGGEST is not readable — the audit cannot guess');
  if (!GearTaxonomy || !GearTaxonomy.CATEGORIES) throw new Error('GearTaxonomy.CATEGORIES is not readable');
  if (!core || !core.LAYER_CLS_SUB) throw new Error('GearPackCore.LAYER_CLS_SUB is not exported');
  return { GearKit, GearTaxonomy, core };
}

function subcategoryIndex(categories) {
  const index = {};
  Object.keys(categories).forEach((cat) => {
    (categories[cat].subs || []).forEach((sub) => { (index[sub] = index[sub] || []).push(cat); });
  });
  return index;
}

/**
 * The audit as a pure function of the tables: no I/O and no process state, so
 * the gate's own tests can hand it drifted tables and read the findings
 * without touching the repo.
 *
 * @param {Object} tables
 * @param {Object} tables.suggest        category → catalog rows
 * @param {Object} tables.categories     category → { subs }
 * @param {string[]} tables.layerClasses every declared layer class
 * @param {Object} tables.layerClsSub    layer class → subcategory label
 * @param {Object} tables.gpLayerSub     the second copy of that mapping
 * @param {Object} tables.sugLayerMap    engine layer key → row layer entry
 * @param {string[]} tables.filingSubs   documented reachability exemptions
 * @returns {{rule: string, subject: string, detail: string}[]}
 */
export function checkVocabularies(tables) {
  const { suggest, categories, layerClasses, layerClsSub, gpLayerSub, sugLayerMap, filingSubs } = tables;
  const findings = [];
  const add = (rule, subject, detail) => findings.push({ rule, subject, detail });

  const categoryKeys = Object.keys(categories);
  const suggestKeys = Object.keys(suggest);

  // V1 — the engine's filing vocabulary against the taxonomy's categories.
  suggestKeys.filter((k) => categoryKeys.indexOf(k) === -1)
    .forEach((k) => add('V1', `GearKit.SUGGEST['${k}']`,
      'a recommendation category the taxonomy does not know — rows filed here cannot be grouped, sectioned or priced'));
  categoryKeys.filter((k) => suggestKeys.indexOf(k) === -1)
    .forEach((k) => add('V1', `GearTaxonomy.CATEGORIES['${k}']`,
      'a category the engine never files under — its columns and sections can never be filled'));

  const subs = subcategoryIndex(categories);
  const subNames = Object.keys(subs);
  // A category with no subcategories of its own still needs a bucket to file
  // rows into, and the optimizer synthesises one from the category's NAME. That
  // is what makes `LAYER_CLS_SUB.other → 'Other'` correct rather than a
  // category name typed into a subcategory slot.
  const synthesisedBuckets = categoryKeys.filter((c) => !(categories[c].subs || []).length);

  // V2 — a label that names nothing real files nothing.
  Object.keys(layerClsSub).forEach((cls) => {
    const label = layerClsSub[cls];
    if (!subs[label] && synthesisedBuckets.indexOf(label) === -1) {
      add('V2', `LAYER_CLS_SUB.${cls} → '${label}'`,
        `neither a subcategory of any category (${subNames.length} known) nor a category with no subcategories of its own`);
    }
  });

  // V3 — every declared layer class says where it files; nothing files under a
  // class nothing declares.
  layerClasses.filter((cls) => !(cls in layerClsSub))
    .forEach((cls) => add('V3', `layer class '${cls}'`,
      'has no LAYER_CLS_SUB entry, so rows carrying it bucket under no section'));
  Object.keys(layerClsSub).filter((cls) => layerClasses.indexOf(cls) === -1)
    .forEach((cls) => add('V3', `LAYER_CLS_SUB.${cls}`,
      'files rows under a layer class nothing declares — a fourth name for one role'));

  // V4 — a subcategory no class can reach is a column nothing can fill.
  const labels = Object.keys(layerClsSub).map((cls) => layerClsSub[cls]);
  subNames.filter((sub) => filingSubs.indexOf(sub) === -1 && labels.indexOf(sub) === -1)
    .forEach((sub) => add('V4', `subcategory '${sub}' (${subs[sub].join(', ')})`,
      'no LAYER_CLS_SUB value can file a row under it, so the column/section it owns can never be filled'));

  // V5 — the catalog's layer slot holds a layer KEY the bridge resolves.
  const bridgeKeys = Object.keys(sugLayerMap || {});
  Object.keys(suggest).forEach((cat) => {
    (suggest[cat] || []).forEach((row) => {
      const layer = row && row.layer;
      if (!layer) return;
      if (bridgeKeys.indexOf(layer) === -1) {
        add('V5', `${cat} › ${row.name} layer: '${layer}'`,
          categoryKeys.indexOf(layer) !== -1
            ? 'a CATEGORY name in the layer slot — SUG_LAYER_MAP resolves layer keys, not categories'
            : 'not a layer key GearPackCore.SUG_LAYER_MAP resolves, so the row renders with no layer');
      }
    });
  });

  // V6 — two copies of one mapping may not disagree, and the bridge must
  // resolve to real layer entries.
  Object.keys(gpLayerSub || {}).forEach((cls) => {
    if (cls in layerClsSub && gpLayerSub[cls] !== layerClsSub[cls]) {
      add('V6', `layer '${cls}'`,
        `GP_LAYER_SUB says '${gpLayerSub[cls]}' and LAYER_CLS_SUB says '${layerClsSub[cls]}' for one role`);
    }
  });
  Object.keys(sugLayerMap || {}).forEach((key) => {
    const entry = sugLayerMap[key];
    const cls = entry && entry.cls;
    if (!cls || layerClasses.indexOf(cls) === -1) {
      add('V6', `SUG_LAYER_MAP['${key}']`,
        `resolves to ${cls ? `layer class '${cls}'` : 'nothing'}, which no table declares`);
    }
  });

  return findings;
}

/** Read the live repo and check it. */
export async function audit() {
  const { GearKit, GearTaxonomy, core } = await loadVocabularies();
  const layerClasses = [...new Set([...Object.keys(core.LAYERS || {}), ...Object.keys(GearKit.LAYER_LABELS || {})])];
  const findings = checkVocabularies({
    suggest: GearKit.SUGGEST,
    categories: GearTaxonomy.CATEGORIES,
    layerClasses,
    layerClsSub: core.LAYER_CLS_SUB || {},
    gpLayerSub: core.GP_LAYER_SUB || {},
    sugLayerMap: core.SUG_LAYER_MAP || {},
    filingSubs: FILING_SUBS,
  });
  return {
    findings,
    counted: {
      categories: Object.keys(GearTaxonomy.CATEGORIES).length,
      subcategories: Object.keys(subcategoryIndex(GearTaxonomy.CATEGORIES)).length,
      layerClasses: layerClasses.length,
      mappedClasses: Object.keys(core.LAYER_CLS_SUB || {}).length,
      layerKeys: Object.keys(core.SUG_LAYER_MAP || {}).length,
      catalogRows: Object.values(GearKit.SUGGEST).reduce((n, rows) => n + (rows || []).length, 0),
      filingSubs: FILING_SUBS.length,
    },
  };
}

const isDirectRun = process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  audit().then((result) => {
    if (process.argv.includes('--json')) {
      console.log(JSON.stringify(result, null, 2));
      process.exit(result.findings.length ? 1 : 0);
    }
    const c = result.counted;
    console.log(`[audit-gear-vocab-drift] ${c.categories} categories · ${c.subcategories} subcategories · `
      + `${c.layerClasses} layer classes (${c.mappedClasses} mapped) · ${c.layerKeys} engine layer keys · ${c.catalogRows} catalog rows`);
    console.log(`[audit-gear-vocab-drift] documented exemptions: ${c.filingSubs} filing sub(s)`);
    if (!result.findings.length) {
      console.log('✓ audit-gear-vocab-drift: the SUGGEST categories, the layer keys, the LAYER_CLS_SUB labels and the taxonomy subcategories agree');
      process.exit(0);
    }
    console.error('');
    console.error(`✗ audit-gear-vocab-drift: ${result.findings.length} vocabulary drift(s):`);
    for (const f of result.findings) {
      console.error(`  [${f.rule}] ${f.subject}`);
      console.error(`        ${f.detail}`);
    }
    console.error('  Fix the vocabulary at its owner, or — for a deliberate design decision —');
    console.error('  document it in FILING_SUBS with the reason it is exempt.');
    process.exit(1);
  }).catch((err) => {
    console.error('✗ audit-gear-vocab-drift: ' + (err && err.message ? err.message : err));
    process.exit(1);
  });
}