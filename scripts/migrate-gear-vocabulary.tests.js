/**
 * scripts/migrate-gear-vocabulary.tests.js
 *
 * Pins the ONE thing the vocabulary migration must never get wrong: that it
 * rewrites exactly the values GearTaxonomy's own rules own, and nothing else.
 * The DB paths (Mongo) are not exercised here — this is the pure half, which is
 * the half that can silently corrupt a user's gear library.
 *
 * Run:  node scripts/migrate-gear-vocabulary.tests.js
 *       (npm test discovers it)
 */
'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

class SimpleTester {
  constructor() { this.passed = 0; this.failed = 0; this.failures = []; }
  group(name, fn) {
    console.log(`\n${name}`);
    const t = new SimpleTester();
    return Promise.resolve(fn(t)).then(() => {
      this.passed += t.passed; this.failed += t.failed;
      this.failures.push(...t.failures);
    });
  }
  assert(cond, msg) {
    if (cond) { this.passed++; } else { this.failed++; this.failures.push(msg); console.log(`  ✗ ${msg}`); }
  }
  report() {
    console.log(`\n${this.passed} passed, ${this.failed} failed`);
    if (this.failed > 0) this.failures.forEach((f) => console.log(`  - ${f}`));
    return this.failed === 0;
  }
}

(async function main() {
  const tester = new SimpleTester();
  const mod = await import(pathToFileURL(path.join(__dirname, 'migrate-gear-vocabulary.mjs')).href);
  const { migrateSubcategoryToken, migrateSubcategoryValue, migrateItemFields } = mod;
  const { GearTaxonomy } = await import(
    pathToFileURL(path.join(__dirname, '..', 'src', 'services', 'GearTaxonomy.mjs')).href);

  await tester.group('step 1 — the renamed value, parent preserved', (t) => {
    t.assert(migrateSubcategoryToken('Clothing 🧥>Camp Layer') === 'Clothing 🧥>Static',
      'a stored token is rewritten with its parent intact');
    t.assert(migrateSubcategoryToken('Camp Layer') === 'Static', 'a bare token is rewritten too');
    t.assert(migrateSubcategoryToken('Clothing 🧥>Static') === 'Clothing 🧥>Static',
      'the canonical value is idempotent (re-running --apply changes nothing)');
    t.assert(migrateSubcategoryToken('') === '' && migrateSubcategoryToken(null) === '',
      'empty stays empty instead of inventing a value');
  });

  await tester.group('step 1 never rewrites a subcategory it does not own', (t) => {
    for (const sub of ['Clothing 🧥>Shell', 'Sleep 🛌>Bag', 'Shelter ⛺>Groundsheet',
      'Cook & Hydration 🍳>Winter Fuel', 'Essentials 🧭>Sun Protection', 'Other']) {
      t.assert(migrateSubcategoryToken(sub) === sub, `untouched: ${sub}`);
    }
    // Only the token's own SUB segment is judged — the taxonomy's rule
    // (`_tokenSegments` reads the last '>' segment) — and everything before it
    // is preserved byte for byte: a migration renames a value, it never
    // restructures a user's stored token.
    t.assert(migrateSubcategoryToken('Clothing 🧥>Shell>Camp Layer') === 'Clothing 🧥>Shell>Static',
      'only the last segment is renamed; the rest of the token is preserved');
    t.assert(migrateSubcategoryToken('Camp Layer Liner') === 'Camp Layer Liner',
      'a label that merely CONTAINS the old words is not the old value');
  });

  await tester.group('step 1 preserves the stored SHAPE (a shape change corrupts the mirror)', (t) => {
    t.assert(JSON.stringify(migrateSubcategoryValue(['Clothing 🧥>Camp Layer', 'Clothing 🧥>Shell'])) ===
      JSON.stringify(['Clothing 🧥>Static', 'Clothing 🧥>Shell']),
      'an array stays an array, member order preserved');
    t.assert(migrateSubcategoryValue('Clothing 🧥>Camp Layer;Sleep 🛌>Bag') === 'Clothing 🧥>Static;Sleep 🛌>Bag',
      "a ';'-joined string stays a ';'-joined string");
    t.assert(migrateSubcategoryValue('') === '' && migrateSubcategoryValue(null) === null,
      'empty / null pass through unchanged');
  });

  await tester.group('step 2 — the backpack moves to its own category', (t) => {
    const legacy = migrateItemFields({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' });
    t.assert(legacy && legacy.category === 'Backpack 🎒' && legacy.subcategory === '',
      'a legacy Essentials>Pack item is relocated and loses the redundant sub');
    const flagged = migrateItemFields({ category: 'Essentials 🧭', isBackpack: true });
    t.assert(flagged && flagged.category === 'Backpack 🎒', 'the explicit flag relocates too');
    const modern = migrateItemFields({ category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack' });
    t.assert(modern === null, 'an already-Backpack item is left alone (its data is already right)');
    t.assert(migrateItemFields({ category: 'Backpack 🎒' }) === null,
      'and so is one with no sub at all');
  });

  await tester.group('step 2 never steals a non-backpack', (t) => {
    for (const item of [
      { category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack Liner' },
      { category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Pack' },
      { category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Headlamp' },
      { category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent' },
      { category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer' },
    ]) {
      const out = migrateItemFields(item);
      // The Clothing row is the RENAME's own case: it may change its sub, but
      // its category must not move.
      if (out) {
        t.assert(out.category === undefined, `${item.name || item.subcategory}: category untouched`);
        t.assert(out.subcategory === 'Clothing 🧥>Static', 'the Clothing token still renames');
      } else {
        t.assert(true, `${item.subcategory}: untouched`);
      }
    }
  });

  await tester.group('both steps together, and one owner for both rules', (t) => {
    const both = migrateItemFields({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack;Clothing 🧥>Camp Layer' });
    t.assert(both && both.category === 'Backpack 🎒' && both.subcategory === '',
      'the backpack step judges the POST-rename tokens, so one pass is enough');
    const samples = [
      'Clothing 🧥>Camp Layer', 'Camp Layer', 'Clothing 🧥>Static', 'Essentials 🧭>Pack', '',
      'Shelter ⛺>Footprint',
    ];
    for (const s of samples) {
      t.assert(migrateSubcategoryValue(s) === GearTaxonomy.normalizeSubcategoryValue(s),
        `script and GearTaxonomy agree on: ${JSON.stringify(s)}`);
    }
    t.assert(GearTaxonomy.subs('Essentials').indexOf('Pack') === -1,
      'the taxonomy no longer offers an Essentials Pack sub (the change this migrates)');
    t.assert(GearTaxonomy.BACKPACK.storageId === 'Backpack 🎒',
      'and the backpack category is the taxonomy’s own descriptor');
    t.assert(GearTaxonomy.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' }) === 'Backpack',
      'the relocation rule the script uses is the taxonomy’s resolution');
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) process.exit(ok ? 0 : 1);
})();
