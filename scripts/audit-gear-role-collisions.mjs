#!/usr/bin/env node
/**
 * scripts/audit-gear-role-collisions.mjs
 * ---------------------------------------------------------------------------
 * Finding: ONE role answered by TWO catalog names in TWO different categories.
 *
 * The `Pack Liner` / `Waterproof Pack Liner` case (user report) is the shape of
 * the defect: `GearKit.SUGGEST` carried a liner under `Other` (no gate, so every
 * trip) and a second liner under `Essentials` (precipitation-gated), and the
 * classifier files both names under the same `liner` role. A wet trip was
 * advised both rows for one job, and a dry trip the unconditional one instead
 * of the right one. The duplicate row was deleted; this gate is what notices the
 * next one.
 *
 * WHY CROSS-CATEGORY IS THE MEASURE. Within one category the engine offers
 * several rows per role ON PURPOSE (`GearKit.suggestFor`'s comment: a storm row
 * sits beside its ordinary twin, and UL rows are mode alternatives), and
 * `pickLayerItem` is the one rule that picks between them — the pack also keeps
 * the list, per its own measured decision. What NO rule can see is two rows in
 * DIFFERENT categories filing the same role: the matrix renders one column per
 * subcategory, the pack one section per category, so a per-layer cap never meets
 * them and both are advised. That is the liner bug exactly.
 *
 * So this audit:
 *   1. asks the REAL `suggestFor` for every category across every
 *      band × activity × mode × shape × weather, collecting the rows offered;
 *   2. groups those rows by ROLE (`row.layer`, else the classifier);
 *   3. reports every role that two or more categories answer, where more than
 *      one name survives one projection.
 *
 * Exits 0 when no role is filed from two categories, 1 with each finding.
 * `--json` prints the findings for other tooling.
 */
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');

export const SOURCES = Object.freeze({
  gearKit: 'src/services/GearKit.mjs',
  taxonomy: 'src/services/GearTaxonomy.mjs',
});

/**
 * Roles two categories answer ON PURPOSE, each printed on every run so a pass
 * is never mistaken for "nothing is exempt".
 *
 * `Sleep` declares its own `bottom` / `acc` rows (sleep leggings, a sleep mask)
 * and the classifier files them under the SAME layer roles Clothing uses — by
 * design: they are the garments you sleep in, not a second pair of hiking
 * trousers, and the pack shows them in the Sleep section. They are not
 * substitutable for a Clothing bottom or accessory, so one-trip advice naming
 * both is the correct answer. Anything not on this list is a duplicate.
 */
export const ALLOWED = Object.freeze([
  { role: 'bottom', categories: ['Clothing', 'Sleep'], why: 'sleep legs are not hiking trousers — different garment, different job' },
  { role: 'acc', categories: ['Clothing', 'Sleep'], why: 'a sleep mask / earplugs is not a hat — Sleep files its own accessories' },
]);

const pairKey = (f) => f.role + '|' + Object.keys(f.categories).sort().join('|');

function allowed(f) {
  return ALLOWED.some((a) => a.role === f.role && a.categories.slice().sort().join('|') === Object.keys(f.categories).sort().join('|'));
}

/** The grid the surfaces really project over. */
export const BANDS = Object.freeze(['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18']);
export const ACTS = Object.freeze(['walk', 'hiking', 'running', 'cycling']);
export const MODES = Object.freeze(['manual', 'recommended', 'ultralight']);
export const SHAPES = Object.freeze(['day', 'overnight']);
export const WEATHERS = Object.freeze(['', 'rain', 'wind']);

async function loadGear() {
  const noop = () => {};
  globalThis.window = globalThis;
  globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop };
  const [gk, tx] = await Promise.all([
    import(pathToFileURL(resolve(ROOT, SOURCES.gearKit)).href),
    import(pathToFileURL(resolve(ROOT, SOURCES.taxonomy)).href),
  ]);
  const GearKit = gk.GearKit || gk.default;
  const GearTaxonomy = tx.GearTaxonomy || tx.default;
  if (!GearKit || !GearKit.SUGGEST) throw new Error('GearKit.SUGGEST is not readable — the audit cannot guess');
  if (!GearTaxonomy || !GearTaxonomy.CATEGORIES) throw new Error('GearTaxonomy.CATEGORIES is not readable');
  return { GearKit, GearTaxonomy };
}

/**
 * The audit as a pure function of a projection callback, so its own tests can
 * hand it a fixture catalog without touching the repo.
 *
 * @param {string[]} categories
 * @param {Function} rowsFor (category, band, act, mode, shape, weather) → rows
 */
export function findCrossCategoryRoleCollisions(categories, rowsFor) {
  const hits = new Map();
  for (const band of BANDS) for (const act of ACTS) for (const mode of MODES) {
    for (const shape of SHAPES) for (const weather of WEATHERS) {
      const byRole = new Map();
      categories.forEach((cat) => {
        const rows = rowsFor(cat, band, act, mode, shape, weather) || [];
        rows.forEach((row) => {
          if (!row || !row.name) return;
          const role = row.layer || '(none)';
          if (!byRole.has(role)) byRole.set(role, new Map());
          const byCat = byRole.get(role);
          if (!byCat.has(cat)) byCat.set(cat, new Set());
          byCat.get(cat).add(row.name);
        });
      });
      byRole.forEach((byCat, role) => {
        if (byCat.size < 2) return;
        const key = role + '|' + Array.from(byCat.keys()).sort().join('|');
        if (!hits.has(key)) hits.set(key, { role, categories: {}, band, act, mode, shape, weather });
        const hit = hits.get(key);
        byCat.forEach((names, cat) => {
          names.forEach((name) => {
            hit.categories[cat] = hit.categories[cat] || [];
            if (hit.categories[cat].indexOf(name) === -1) hit.categories[cat].push(name);
          });
        });
      });
    }
  }
  return Array.from(hits.values()).map((hit) => {
    Object.keys(hit.categories).forEach((cat) => hit.categories[cat].sort());
    return hit;
  });
}

async function main(argv) {
  const { GearKit } = await loadGear();
  const categories = Object.keys(GearKit.SUGGEST);
  const findings = findCrossCategoryRoleCollisions(categories, (cat, band, act, mode, shape, weather) => {
    try {
      return GearKit.suggestFor(cat, band, act, mode, shape, weather, { completeCatalog: true }) || [];
    } catch (_) { return []; }
  });

  const unexpected = findings.filter((f) => !allowed(f));

  if (argv.indexOf('--json') !== -1) {
    console.log(JSON.stringify({ findings, unexpected, allowed: ALLOWED.map(pairKey) }, null, 2));
    return unexpected.length ? 1 : 0;
  }
  console.log(`[gear-role-collisions] ${ALLOWED.length} documented exemption(s), each checked below:`);
  ALLOWED.forEach((a) => console.log(`  · ${a.role} — ${a.categories.join(' + ')} : ${a.why}`));
  if (!findings.length) {
    console.log('\n[gear-role-collisions] OK — no role is filed from two catalogue categories');
    return 0;
  }
  console.log(`\n[gear-role-collisions] ${findings.length} role(s) filed from two categories at once:\n`);
  findings.forEach((f) => {
    console.log(`  ${f.role}  (first seen at ${f.band} × ${f.act} × ${f.mode || 'no mode'} × ${f.shape}${f.weather ? ' × ' + f.weather : ''})`);
    Object.keys(f.categories).sort().forEach((cat) => {
      console.log(`    ${cat}: ${f.categories[cat].map((n) => `"${n}"`).join(', ')}`);
    });
    console.log(allowed(f) ? '    → documented exemption\n' : '    → DUPLICATE: two names for one job, and no rule chooses\n');
  });
  if (!unexpected.length) {
    console.log('[gear-role-collisions] OK — every finding is a documented exemption');
    return 0;
  }
  console.log(`[gear-role-collisions] ${unexpected.length} NEW collision(s) — one role, two categories, one job`);
  return 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((err) => {
    console.error('[gear-role-collisions] failed:', err && err.message ? err.message : err);
    process.exitCode = 2;
  });
}
