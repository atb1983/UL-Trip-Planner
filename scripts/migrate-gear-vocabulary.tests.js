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
      { category: 'Companion 🐕', subcategory: 'Companion 🐕>Dog Pack' },
      { category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Headlamp' },
      { category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tent' },
    ]) {
      t.assert(migrateItemFields(item) === null, `${item.subcategory}: untouched`);
    }
    // The Clothing row is the RENAME's own case: it may change its sub, but its
    // category must not move.
    const renamed = migrateItemFields({ category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Camp Layer' });
    t.assert(renamed && renamed.category === undefined
      && renamed.subcategory === 'Clothing 🧥>Static',
      'the Clothing token still renames and keeps its category');
  });

  await tester.group('step 2 files a pack liner with the pack — without eating its sub', (t) => {
    // Since the pack was split into pack / liner / cover / other (2026-12), a
    // liner is a subcategory OF the Backpack category: the row follows the pack.
    // It is not the pack ITSELF, so the redundant-'Pack' drop must not run.
    const liner = migrateItemFields({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack Liner' });
    t.assert(liner && liner.category === 'Backpack 🎒',
      'a Pack Liner moves to the Backpack category');
    t.assert(liner.subcategory === undefined,
      '…and keeps its liner sub (only the redundant Pack token is dropped)');
  });

  await tester.group('both steps together, and one owner for both rules', (t) => {
    const both = migrateItemFields({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack;Clothing 🧥>Camp Layer' });
    t.assert(both && both.category === 'Backpack 🎒' && both.subcategory === '',
      'the backpack step judges the POST-rename tokens, so one pass is enough');
    const samples = [
      'Clothing 🧥>Camp Layer', 'Camp Layer', 'Clothing 🧥>Static', 'Essentials 🧭>Pack', '',
      'Shelter ⛺>Footprint',
      // The Essentials phone sub's RENAME (it was published as 'Phone'; the
      // engine's `phone` role is unchanged) — same contract as the other two,
      // which is why it belongs in this list rather than a rule of its own.
      'Essentials 🧭>Phone',
    ];
    for (const s of samples) {
      t.assert(migrateSubcategoryValue(s) === GearTaxonomy.normalizeSubcategoryValue(s),
        `script and GearTaxonomy agree on: ${JSON.stringify(s)}`);
    }
    t.assert(GearTaxonomy.subs('Essentials').indexOf('Pack') === -1,
      'the taxonomy no longer offers an Essentials Pack sub (the change this migrates)');
    // Retired subcategory: a stored `Shelter ⛺>Footprint` must be REWRITTEN to
    // the surviving sub, not merely tolerated. Tolerating it would leave the
    // row filed on a subcategory no surface renders, which is how a retired
    // value turns into an item that silently disappears from every section.
    t.assert(GearTaxonomy.subs('Shelter').indexOf('Footprint') === -1
      && migrateSubcategoryValue('Shelter ⛺>Footprint') === 'Shelter ⛺>Groundsheet',
      'the retired Footprint subcategory is rewritten into Groundsheet on migration');
    t.assert(GearTaxonomy.BACKPACK.storageId === 'Backpack 🎒',
      'and the backpack category is the taxonomy’s own descriptor');
    t.assert(GearTaxonomy.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' }) === 'Backpack',
      'the relocation rule the script uses is the taxonomy’s resolution');
  });

  await tester.group('step 3 — a mispaired pair is re-parented under its owner', (t) => {
    const sun = migrateItemFields({ category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection' });
    t.assert(sun && sun.category === 'Essentials 🧭' && sun.subcategory === 'Essentials 🧭>Sun Protection',
      'Clothing 🧥>Sun Protection is re-parented to Essentials 🧭 (the sunscreen report)');
    // Array shape must survive: the DTO's subcategory is an array, the sheet
    // cell is a ';'-string, and a shape change corrupts the mirror.
    const arr = migrateItemFields({ category: 'Clothing 🧥', subcategory: ['Clothing 🧥>Sun Protection'] });
    t.assert(Array.isArray(arr && arr.subcategory) && arr.subcategory[0] === 'Essentials 🧭>Sun Protection'
      && arr.category === 'Essentials 🧭', 'an array subcategory stays an array, re-parented');
    const str = migrateItemFields({ category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection;Clothing 🧥>Navigation' });
    t.assert(str && str.subcategory === 'Essentials 🧭>Sun Protection;Essentials 🧭>Navigation',
      "a ';'-joined string stays a string, and every token moves to the one owner");
    // A mixed value where ONE segment belongs to the item's own category is not
    // a mispair: `_hasSub` answers "does the sub name a sub of this category"
    // for any segment, so the taxonomy declines and the migration follows it.
    t.assert(migrateItemFields({
      category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection;Clothing 🧥>Socks',
    }) === null, 'one matching segment makes the whole value the category’s own');
    // A bare token carries no parent to rewrite — the CATEGORY is corrected but
    // the token is left byte-identical (no parent is invented), so the write
    // carries only the category.
    const bare = migrateItemFields({ category: 'Clothing 🧥', subcategory: 'Sun Protection' });
    t.assert(bare && bare.category === 'Essentials 🧭' && bare.subcategory === undefined,
      'a bare sub token is re-parented only in the CATEGORY, never given an invented parent');
    // Idempotent: the migrated values are already canonical, so a re-run writes
    // nothing (a staged rollout must be safe to repeat).
    t.assert(migrateItemFields({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Sun Protection' }) === null,
      'the migrated pair is already canonical, so a second pass is a no-op');
  });

  await tester.group('step 3 declines what it cannot decide', (t) => {
    // A sub the item's OWN category owns is not a mispair.
    t.assert(migrateItemFields({ category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms' }) === null,
      "a sub of the item's own category is never moved");
    // Ambiguity is a real answer: 'Bottoms' is a sub of BOTH Clothing and
    // Sleep, so a non-owner parent must not be re-parented on a coin flip.
    const ambiguous = migrateItemFields({ category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Bottoms' });
    t.assert(ambiguous === null, 'an ambiguous owner (Bottoms: Clothing or Sleep) is declined');
    // A legacy / distinct label is not canonical, so its group is preserved.
    t.assert(migrateItemFields({ category: 'Footwear 👟', subcategory: 'Footwear 👟>Sun Protection' }) === null,
      'a non-canonical category keeps its own group');
    // A sub no category owns is left alone.
    t.assert(migrateItemFields({ category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Ankle Liner' }) === null,
      'an unowned sub token is never re-parented');
    // THE GUARD: a pair correction re-parents, so a blank category (or a blank
    // sub) must decline — resolving from the sub alone would fabricate a
    // category the caller never stated.
    t.assert(migrateItemFields({ category: '', subcategory: 'Sun Protection' }) === null,
      'a blank category is not guessed from its sub');
    t.assert(migrateItemFields({ category: 'Clothing 🧥', subcategory: '' }) === null,
      'a blank sub has nothing to re-parent');
    // Malformed / non-object values stay null, exactly like every other step.
    t.assert(migrateItemFields({ category: 'Clothing 🧥', subcategory: 123 }) === null,
      'a non-string/array subcategory is not parsed');
    t.assert(migrateItemFields(null) === null && migrateItemFields('nope') === null,
      'a non-object item is a no-op');
    t.assert(migrateItemFields({ category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack' }) === null,
      'the pack row is the Backpack rules’ own, never re-parented here');
  });

  await tester.group('step 3 is the taxonomy’s own rule, not a copy', (t) => {
    const cases = [
      { category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection' },
      { category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Navigation' },
      { category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Stove' },
      { category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Socks' },
      { category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Ankle Liner' },
    ];
    for (const item of cases) {
      const out = migrateItemFields(item);
      const ref = GearTaxonomy.correctedCategoryPair(item);
      const scriptCat = out && out.category !== undefined ? out.category : undefined;
      const refCat = ref ? ref.category : undefined;
      t.assert(scriptCat === refCat,
        `script and GearTaxonomy agree on the pair: ${JSON.stringify(item.subcategory)}`);
    }
    // The migration must never MOVE a category that the read side would not:
    // the storage id it writes is the canonical form of what the READ side
    // (`resolveCategory`) already answers for that row.
    for (const item of cases) {
      const out = migrateItemFields(item);
      t.assert(out === null || out.category === undefined
        || out.category === GearTaxonomy.storageId(GearTaxonomy.resolveCategory(item)),
        `the rewritten category is what resolveCategory already answers: ${JSON.stringify(item.subcategory)}`);
    }
  });

  const ok = tester.report();
  if (typeof process !== 'undefined' && process.exit) process.exit(ok ? 0 : 1);
})();
