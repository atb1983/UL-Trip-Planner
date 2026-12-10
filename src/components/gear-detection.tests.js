/**
 * gear-detection.tests.js — unit tests for the Gear Detection Service
 * (src/components/gear-detection.mjs), the 🪄 Auto-Fill brain.
 *
 * Covers the flagship free-text example ("adidas t shirt merino blue" →
 * category + brand + weight + Google product link), brand detection
 * (dictionary + first-word heuristic + stopword guard), weight resolution
 * priority (sub-type → gear-weight-estimates fixture → category fallback),
 * URL encoding/noise stripping, and unknown-input safety. The photo is NOT
 * invented client-side anymore (user request): detect() returns an empty
 * photoUrl and the dialog resolves the ACTUAL first match via the
 * server-owned image adapter using the cleaned `query`.
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/** Load the service in a fresh vm sandbox, optionally with a fixture stub and
 *  extra window globals (e.g. a GearTaxonomy stand-in — the stored-row repair
 *  asks the taxonomy's import-label mapper). */
function loadService(gearEstimates, extraWindow) {
  const source = fs.readFileSync(path.join(__dirname, 'gear-detection.mjs'), 'utf8');
  const window = Object.assign({ GEAR_WEIGHT_ESTIMATES: gearEstimates || null }, extraWindow || {});
  window.window = window;
  const sandbox = { window, console };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'gear-detection.mjs' });
  return window.globalGearDetection;
}

function run() {
  const det = loadService();
  // Arrays/objects created inside the VM realm — normalize via JSON.
  const norm = (v) => JSON.parse(JSON.stringify(v));

  // ── 1. Flagship example: "adidas t shirt merino blue" ────────────────
  {
    const d = det.detect('adidas t shirt merino blue');
    assert.equal(d.category, 'Clothing 🧥', 'category detected from "shirt"');
    assert.equal(d.brand, 'Adidas', 'brand detected from dictionary');
    assert.equal(d.weightEstimateGrams, 150, 'weight estimate ~150 g for a t-shirt');
    assert.equal(d.weightLabel, '~150 g', 'weight label is human-friendly');
    assert.equal(d.photoUrl, '', 'no photo URL is invented client-side (the dialog fetches the real first match via the server adapter)');
    assert.ok(d.productUrl.startsWith('https://www.google.com/search?q='), 'product URL is a Google search');
    assert.ok(!d.productUrl.includes(' '), 'product URL is URL-encoded (no raw spaces)');
    assert.ok(!d.query.includes(' '), 'query is URL-encoded (no raw spaces)');
    assert.ok(d.query.includes('adidas') && d.query.includes('shirt'), 'query keeps brand + type for the server-side photo lookup');
    assert.ok(!d.query.includes('blue'), 'color noise stripped from the query');
  }

  // ── 1b. "UL underwear" is a BOTTOM, not a top ────────────────────────
  // User report 2026-11-23: 'underwear' sat in the top-garment rule, so the
  // importer filed it under Active Layer. Briefs and boxers are worn below the
  // waist; a bra is not.
  {
    const undies = det.detect('UL underwear');
    assert.equal(undies.category, 'Clothing 🧥', 'underwear is clothing');
    assert.equal(undies.subCategory, 'Bottoms', '"UL underwear" files as Clothing > Bottoms');
    assert.equal(det.detect('Merino boxers').subCategory, 'Bottoms', 'boxers are bottoms');
    assert.equal(det.detect('Sports bra').subCategory, 'Active Layer',
      'a bra is still the worn top layer, not a bottom');
    // A silicone/rain overshoe is carried OVER the walking pair, so it must not
    // be imported as the Shoes the trip is already wearing.
    assert.equal(det.detect('Silicone Waterproof Shoe Covers').category, 'Other 📦',
      'shoe covers file under Other, not Clothing > Shoes');
  }

  // ── 1c. A description keyword may not refile the row ─────────────────
  // User report 2026-12-06: "this was imported as a backpack->pack. which is
  // not correct. this is more like a Other". The importer detects on name +
  // description + brand joined together, so one keyword in a product blurb
  // decided the whole row: "Tick card" with "… backpack …" in its description
  // became Backpack › Pack WITH a derived 12 kg comfort weight, although its
  // own name has an explicit rule (Other › Hygiene).
  {
    assert.equal(typeof det.detectItem, 'function',
      'the importer entry point (name first, text second) is exposed');
    const tick = det.detectItem('Tick card',
      'Tick card survival tick remover for hiking backpack camping');
    assert.equal(tick.category, 'Other 📦',
      'the item NAME decides the category (got ' + tick.category + ')');
    assert.equal(tick.subCategory, 'Hygiene', 'and its subcategory (Other › Hygiene)');
    assert.equal(tick.isBackpack, false,
      'a keyword in the DESCRIPTION does not make it a backpack');
    assert.equal(tick.comfortWeightG, undefined,
      'so no backpack comfort weight is derived for it');
    assert.deepEqual(norm(tick.tags), ['other', 'hygiene'],
      'and the overruled category\'s tags are not carried over');

    // …while a name that says NOTHING still reads the row text: a bare SKU with
    // a real description must keep detecting, or the fix would blind the importer.
    const sku = det.detectItem('1005005576156458', 'Ultralight 20L backpack for hiking');
    assert.equal(sku.category, 'Backpack 🎒',
      'an unhelpful name falls back to the description (got ' + sku.category + ')');
    assert.equal(sku.isBackpack, true, 'and the backpack extras still derive');

    // A stated range in the description is still evidence the name cannot carry.
    const stated = det.detectItem('Insulated pants', 'rated -4 to 0 degrees');
    assert.equal(stated.category, 'Clothing 🧥',
      'the name files the garment (got ' + stated.category + ')');
    assert.ok(/range0_2|lt0/.test(String(stated.bestForTemp)),
      'the description\'s stated band is kept (' + stated.bestForTemp + ')');
  }

  // ── 1d. A bare "cord" / "clip" is not a tent stake ────────────────
  // User report 2026-12-06: "this was imported as a shelter->stakes. but is is
  // a clothing->bottom item" — a pair of ASICS running tights. The Stakes rule
  // contained `\bcords?\b` and `\bclips?\b` and sits near the TOP of the table,
  // so the notes' "an elastic belt with a cord will help to perfectly fit the
  // size of your figure" decided the row. The generic nouns are now qualified
  // (guy/shock/bungee cord, tent/guy/line clip) while every word that actually
  // names pitching gear still fires.
  {
    assert.notEqual(det.detect('a cord').category, 'Shelter ⛺',
      'a bare "cord" is not shelter gear (got ' + det.detect('a cord').category + ')');
    assert.notEqual(det.detect('a clip').category, 'Shelter ⛺',
      'a bare "clip" is not shelter gear (got ' + det.detect('a clip').category + ')');
    assert.equal(det.detect('MSR Groundhog Tent Stakes').subCategory, 'Stakes', 'tent stakes still file as Stakes');
    assert.equal(det.detect('Tent pegs x8').subCategory, 'Stakes', 'pegs still file as Stakes');
    assert.equal(det.detect('Guy lines').subCategory, 'Stakes', 'guy lines still file as Stakes');
    assert.equal(det.detect('Shock cord for tent pole').subCategory, 'Stakes', 'shock cord still files as Stakes');

    const tights = 'Black Green ASICS Stripe Knee Tight (3/4-length running tights) in black with neon/lime green tights';
    const notes = 'An elastic belt with a cord will help to perfectly fit the size of your figure. '
      + 'In the lumbar region there is a small pocket with a zipper for keys or a phone.';
    const row = det.detectItem(tights, tights + ' ' + notes);
    assert.equal(row.category, 'Clothing 🧥', 'the tights are clothing even with a cord in the notes (got ' + row.category + ')');
    assert.equal(row.subCategory, 'Bottoms', 'and a bottom (got ' + row.subCategory + ')');
  }

  // ── 1e. The stored-row repair covers any row a description refiled ───
  // The import fix only helps NEW rows. Rows already in the closet keep the
  // answer the old rule wrote, so the repair takes its rule from the diagnosis
  // (name contradicts the stored category, and the name + notes reproduce the
  // stored one) instead of from a list of categories.
  {
    assert.equal(typeof det.repairTextRefiledRows, 'function',
      'the stored-row repair is exposed on the detector bridge');
    const items = [
      { name: 'Black Green ASICS Stripe Knee Tight (3/4-length running tights) in black with neon/lime green tights',
        category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Stakes', weight: 100,
        notes: 'An elastic belt with a cord will help to perfectly fit the size of your figure.' },
      { name: 'Green Kiprun trail running T-shirt, Kiprun Run 500 UL',
        category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true, comfortWeightG: 12000, weight: 90 },
      { name: 'Osprey Exos 58 Backpack', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true, capacityL: 58 },
      // No notes ⇒ no proof for a non-pack category: the row is left alone.
      { name: 'Silk Sleeping Bag Liner', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Stakes', weight: 120 },
    ];
    assert.equal(det.repairTextRefiledRows(items), true, 'the repair reports that it moved something');
    assert.equal(items[0].category, 'Clothing 🧥',
      'the tights leave Shelter > Stakes (got ' + items[0].category + ')');
    assert.equal(items[0].subcategory, 'Clothing 🧥>Bottoms', 'and land in Clothing > Bottoms');
    assert.equal(items[0].weight, 100, 'their own weight is untouched');
    assert.equal(items[1].category, 'Clothing 🧥', 'the shirt still leaves the pack category');
    assert.equal(items[1].isBackpack, undefined, 'and gives up the backpack flag');
    assert.equal(items[2].category, 'Backpack 🎒', 'a real pack is never refiled');
    assert.equal(items[2].capacityL, 58, 'nor loses its capacity');
    assert.equal(items[3].category, 'Shelter ⛺',
      'a row with no notes and no pack claim is left exactly as it is');
    assert.equal(det.repairTextRefiledRows(items), false, 'a second pass is a no-op');
    assert.equal(det.repairTextRefiledRows(null), false, 'non-array input returns false');
  }

  // ── 1e-ii. A pack accessory stored as the pack itself ────────────────
  // The stored rows the old rule order wrote: same CATEGORY, wrong sub (Pack),
  // plus the backpack-only facts that came with it. Only the generic Pack sub is
  // repaired, and only to the two accessory subs the misfiled rule claimed — a
  // reader's own filing is never moved.
  {
    const items = [
      { name: 'Backpack Naturehike - Rain Cover', category: 'Backpack 🎒',
        subcategory: 'Backpack 🎒>Pack', isBackpack: true, comfortWeightG: 12000, weight: 30 },
      { name: 'Some Cover I filed myself', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Other', weight: 40 },
      { name: 'Osprey Exos 58 Backpack', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true, capacityL: 58 },
    ];
    assert.equal(det.repairTextRefiledRows(items), true, 'the repair moved the misfiled accessory');
    assert.equal(items[0].subcategory, 'Backpack 🎒>Waterproof Cover',
      'the rain cover leaves Pack for Waterproof Cover (got ' + items[0].subcategory + ')');
    assert.equal(items[0].category, 'Backpack 🎒', 'and stays in the pack category');
    assert.equal(items[0].weight, 30, 'its own weight is untouched');
    assert.equal(items[0].isBackpack, undefined, 'the backpack flag leaves with the filing');
    assert.equal(items[0].comfortWeightG, undefined, 'and so does the comfort load it never had');
    assert.equal(items[1].subcategory, 'Backpack 🎒>Other',
      'a sub the reader chose is never rewritten, even for a cover');
    assert.equal(items[2].subcategory, 'Backpack 🎒>Pack', 'a real pack keeps Pack');
    assert.equal(items[2].capacityL, 58, 'and its capacity');
    assert.equal(det.repairTextRefiledRows(items), false, 'a second pass is a no-op');
  }

  // ── 1e-iii. A refuse bag is pack kit, and it is Backpack › Other ─────
  // User report 2026-12-10: a "Backpackack Liner (Trash bag)" sat in Essentials
  // › First Aid — the generic `backpack|duffel|…→Essentials` rule fired on the
  // word "Backpack" inside "Backpackack", and a refuse bag is not first-aid kit.
  // It files as Backpack › Other (the user's own words: "this recommendation
  // should be a backpack-others instead of essentials-first aid"), never
  // Essentials, and never as a purpose-made Pack Liner.
  {
    const matTarp = det.detect('Backpackack Liner (Trash bag)');
    assert.equal(matTarp.category, 'Backpack 🎒',
      'a trash bag travels inside the pack (got ' + matTarp.category + ')');
    assert.equal(matTarp.subCategory, 'Other', 'and files under Backpack › Other');
    assert.equal(det.detect('Trash Bag Liner').subCategory, 'Other', 'a generic trash bag liner too');
    assert.equal(det.detect('Trash Bag Liner').category, 'Backpack 🎒', 'and always in the pack category');
    assert.equal(det.detect('Refuse sack').subCategory, 'Other', 'a refuse sack is the same kit');
    assert.equal(det.detect('Garbage bag').category, 'Backpack 🎒', 'so is a garbage bag');

    // The purpose-made liner keeps its own sub, and a cover stays a cover.
    assert.equal(det.detect('Nyloflume Pack Liner').subCategory, 'Pack Liner', 'a purpose-made liner → Pack Liner');
    assert.equal(det.detect('Backpack Liner').subCategory, 'Pack Liner', 'a "Backpack Liner" is a liner, not the bag');
    assert.equal(det.detect('Osprey Rain Cover 35L').subCategory, 'Waterproof Cover', 'a cover is untouched');

    // THE STORED ROW the old rule wrote: filed Essentials › First Aid, and no
    // notes to prove it, so the name is the evidence (same rule as the pack and
    // sleep-wear heals). A row filed elsewhere with a sub of its own stays.
    const rows = [
      { name: 'Backpackack Liner (Trash bag)', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>First Aid', notes: '' },
      { name: 'Backpackack Liner (Trash bag)', category: 'Essentials 🧭', subcategory: '' },
      { name: 'First aid kit', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>First Aid' },
    ];
    assert.equal(det.repairTextRefiledRows(rows), true, 'the stored trash bag is refiled');
    assert.equal(rows[0].category, 'Backpack 🎒', 'out of Essentials › First Aid');
    assert.equal(rows[0].subcategory, 'Backpack 🎒>Other', 'into Backpack › Other');
    assert.equal(rows[1].subcategory, 'Backpack 🎒>Other', 'the unfiled copy lands in the same place');
    assert.equal(rows[2].subcategory, 'Essentials 🧭>First Aid', 'a real first aid kit never moves');
    assert.equal(det.repairTextRefiledRows(rows), false, 'a second pass is a no-op');
  }

  // ── 1f. A short word may not fire from inside a longer one ──────────
  // User report 2026-12-06: "this is a long sleeve t shirt, and it should be
  // imported as such" — a Reebok ACTIVCHILL long-sleeve thumbhole tee imported
  // as Essentials › First Aid. Two causes, both short-word leaks: the First Aid
  // rule carried unanchored `tape` (every running-tee blurb says "tapered fit")
  // and the garment rule had NO form of "long-sleeve", so nothing claimed the
  // row before that leak did.
  {
    const tee = 'Grey Reebok ACTIVCHILL long-sleeve running thumbhole';
    assert.equal(det.detect(tee).category, 'Clothing 🧥',
      'a long-sleeve tee is a garment (got ' + det.detect(tee).category + ')');
    assert.equal(det.detect(tee).subCategory, 'Active Layer', '...the worn top layer');
    assert.equal(det.detect('Merino long sleeve').subCategory, 'Active Layer', 'any long-sleeve top');

    // The leak itself, on the phrase every product description uses.
    assert.equal(det.detect('Tapered fit running tee').category, 'Clothing 🧥',
      '"tapered" is not a roll of tape');
    assert.equal(det.detect('Tapered trousers').subCategory, 'Bottoms',
      'and a pair of tapered trousers is a bottom (trousers was missing from the Bottoms rule)');
    // A real roll of tape — including the one-word brand name — still files.
    assert.equal(det.detect('Adhesive tape').subCategory, 'First Aid', 'a roll of tape is still First Aid');
    assert.equal(det.detect('Leukotape').subCategory, 'First Aid', 'and so is Leukotape, which is one word');

    // The same class, in the cookware rule: unanchored `pan` fired from inside
    // "panorama" and filed a map as Cookware.
    assert.equal(det.detect('Panorama map').category, 'Essentials 🧭', '"panorama" is not cookware');
    assert.equal(det.detect('Frying pan').subCategory, 'Cookware', 'a frying pan still is');
    // …and the garment rule's own short words are anchored too.
    assert.ok(!det.detect('Laptop sleeve').category, '"laptop" is not a worn top');
    assert.ok(!det.detect('Bracelet').category, '"bracelet" is not a bra');

    // The stored row: its notes say "tapered", so the old rule filed it First
    // Aid. The repair recognises the word the rule no longer fires on.
    const stored = [{
      name: tee, category: 'Essentials 🧭', subcategory: 'Essentials 🧭>First Aid',
      weight: 173, notes: 'Tapered fit with thumbholes.',
    }];
    assert.equal(det.repairTextRefiledRows(stored), true, 'the stored tee is refiled');
    assert.equal(stored[0].subcategory, 'Clothing 🧥>Active Layer',
      'and lands in Clothing > Active Layer (got ' + stored[0].subcategory + ')');
    assert.equal(stored[0].weight, 173, 'its own 173 g is untouched');

    // NO NOTES, but the row still carries the file's label: `1-layer` maps to
    // Clothing › Active Layer through the taxonomy's own import mapper, which is
    // the same answer the NAME gives — so the row was labelled clothing and
    // filed elsewhere. (The real taxonomy is not loaded here; this stands in for
    // the mapper's contract.)
    const withTax = loadService(null, {
      GearTaxonomy: {
        classifyImportCategory: (raw) => (/^\s*1-layer\s*$/i.test(String(raw))
          ? { category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer' } : null),
        normalizeCategory: (v) => v,
        isCanonical: () => true,
      },
    });
    const tagged = [{
      name: tee, category: 'Essentials 🧭', subcategory: 'Essentials 🧭>First Aid',
      weight: 173, tags: ['1-layer', 'running'],
    }];
    assert.equal(withTax.repairTextRefiledRows(tagged), true,
      'a stored label that maps to the name\'s own category also proves the misfile');
    assert.equal(tagged[0].subcategory, 'Clothing 🧥>Active Layer', '— refiled to where the label and the name agree');
    assert.equal(withTax.repairTextRefiledRows(tagged), false, 'and a second pass is a no-op');
  }

  // ── 1g. A phone holder is not a tent stake ─────────────────────
  // User report 2026-12-06: "this is a ´others´ category not a shelter-> stakes"
  // — a "Bike Mobile Holder Clip" imported as Shelter › Stakes, because the
  // Stakes rule used to contain a bare `\bclips?\b`.
  {
    const holder = det.detect('Bike Mobile Holder Clip');
    assert.equal(holder.category, 'Other 📦',
      'a phone/bike clip is Other (got ' + holder.category + ')');
    assert.equal(holder.subCategory, 'Electronics', 'and the Electronics bucket, where device accessories live');
    assert.equal(det.detect('Phone Holder').subCategory, 'Electronics', 'same for a plain phone holder');
    assert.equal(det.detect('Bike Mount').subCategory, 'Electronics', 'and a bike mount');
    // The words that actually name pitching gear are untouched.
    assert.equal(det.detect('Tent pegs x8').subCategory, 'Stakes', 'tent pegs are still Stakes');
    assert.equal(det.detect('Tent clips').subCategory, 'Stakes', 'so are tent clips (a QUALIFIED clip)');

    // The stored row: the leak word is in its NAME, and it has no notes at all —
    // which is why the proof now reads the name too.
    const rows = [{ name: 'Bike Mobile Holder Clip', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Stakes', weight: 0, tags: ['bike'] }];
    assert.equal(det.repairTextRefiledRows(rows), true, 'the stored clip is refiled');
    assert.equal(rows[0].subcategory, 'Other 📦>Electronics',
      '…to Other > Electronics (got ' + rows[0].subcategory + ')');
    assert.equal(det.repairTextRefiledRows(rows), false, 'a second pass is a no-op');
    const stakes = [{ name: 'MSR Groundhog Tent Stakes', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Stakes' }];
    assert.equal(det.repairTextRefiledRows(stakes), false, 'a genuine tent stake is never refiled');
  }

  // ── 2. Brand detection ───────────────────────────────────────────────
  {
    assert.equal(det.detect('Patagonia Nano Puff Jacket').brand, 'Patagonia', 'dictionary brand');
    assert.equal(det.detect("Arc'teryx Atom LT Hoody").brand, "Arc'teryx", 'apostrophe brand');
    assert.equal(det.detect('The North Face Summit Jacket').brand, 'The North Face', 'multi-word brand');
    assert.equal(det.detect('Osprey Exos 58 Backpack').brand, 'Osprey', 'brand before product line');
    assert.equal(det.detect('Therm-a-Rest NeoAir XLite NXT').brand, 'Therm-a-Rest', 'hyphenated brand via product line');
    assert.equal(det.detect('CuloClean Bidet').brand, 'Culoclean', 'first-word heuristic for unknown brands');
    assert.equal(det.detect('Garmin inReach Mini 2').brand, 'Garmin', 'brand + product family');
    assert.equal(det.detect('Outdoor Research Helium Jacket').brand, 'Outdoor Research', 'multi-word brand not blocked by stopword');
    assert.equal(det.detect('Insulated Jacket').brand, null, 'generic descriptor is never guessed as a brand');
    assert.equal(det.detect('Down Jacket').brand, null, 'down is never guessed as a brand');
    assert.equal(det.detect('Merino Wool Socks').brand, null, 'merino is never guessed as a brand');
  }

  // ── 3. Weight resolution priority ────────────────────────────────────
  {
    // Sub-type default wins over the fixture for a t-shirt.
    const withFixture = loadService({
      '10. Packs': { backpack: { weight: 1.2, icon: '🎒' }, 'dry bag': { weight: 0.05, icon: '📦' } },
      '01. Clothing - Layer 1 (Thermal)': { 'long-sleeve shirt': { weight: 0.14, icon: '👕' } }
    });
    assert.equal(withFixture.detect('adidas t shirt merino blue').weightEstimateGrams, 150, 'sub-type t-shirt estimate wins');
    assert.equal(withFixture.detect('Osprey hiking backpack 58L').weightEstimateGrams, 1200, 'fixture kg → grams (backpack 1.2 kg)');
    // Sub-type order: socks before generic merino.
    assert.equal(det.detect('Merino Wool Socks').weightEstimateGrams, 50, 'socks estimate beats generic merino');
    // Category fallback when neither sub-type nor fixture matches.
    assert.equal(det.detect('MSR Hubba Hubba 2 Tent').weightEstimateGrams, 500, 'sleep category fallback');
    // Sized backpacks get the capacity-driven estimate (58 L × 22 + 250),
    // not the tiny Essentials fallback.
    assert.equal(det.detect('Osprey Exos 58 Backpack').weightEstimateGrams, 1526, 'backpack weight scales with capacity');
  }

  // ── 3b. Backpack-as-gear: category + capacity + comfort estimates ────
  {
    // Flagship example (user request): '20L backpack osprey' → the new
    // Backpack main category, capacity parsed from the explicit liter
    // marker, and comfort weight derived from capacity (20 L × 0.25 = 5 kg).
    const d = det.detect('20L backpack osprey');
    assert.equal(d.category, 'Backpack 🎒', 'backpack name → Backpack main category');
    assert.equal(d.subCategory, 'Pack', 'backpack files under Backpack>Pack');
    assert.equal(d.isBackpack, true, 'backpack flagged');
    assert.equal(d.capacityL, 20, 'capacity parsed from explicit liter marker');
    assert.equal(d.comfortWeightG, 5000, 'comfort weight derived from capacity (5 kg)');
    assert.equal(d.weightEstimateGrams, 690, 'weight estimate scales with capacity (20 × 22 + 250)');
    assert.equal(d.weightType, 0, 'backpack always carries (base weight)');
    assert.deepEqual(norm(d.tags), ['essentials', 'carry'], 'backpack tags');

    // Bare-number capacity (Osprey Exos 58 → 58 L) + derived comfort.
    const exos = det.detect('Osprey Exos 58 Backpack');
    assert.equal(exos.capacityL, 58, 'bare in-range number is the capacity');
    assert.equal(exos.comfortWeightG, 15000, '58 L → 14.5 rounds to 15 kg comfort');
    assert.equal(exos.weightEstimateGrams, 1526, '58 L → 1526 g estimate');

    // No capacity hint → median defaults (weight 1500 g, comfort 12 kg).
    const bare = det.detect('Osprey backpack');
    assert.equal(bare.capacityL, null, 'no capacity hint in the name');
    assert.equal(bare.weightEstimateGrams, 1500, 'median pack weight fallback');
    assert.equal(bare.comfortWeightG, 12000, 'median 12 kg comfort fallback');

    // Non-literal numbers out of pack range are ignored (cubic-inch codes).
    const hyperlite = det.detect('Hyperlite 2400 Backpack');
    assert.equal(hyperlite.isBackpack, true, 'cubic-inch-coded pack is still a backpack');
    assert.equal(hyperlite.capacityL, null, 'out-of-range number is NOT parsed as liters');
    assert.equal(hyperlite.comfortWeightG, 12000, 'median comfort when capacity unknown');

    // Non-backpack items never get capacity/comfort extras.
    const tent = det.detect('MSR Hubba Hubba 2 Tent');
    assert.equal(tent.isBackpack, false, 'tent is not a backpack');
    assert.equal(tent.capacityL, null, 'no capacity for non-backpacks');
    assert.equal(tent.comfortWeightG, undefined, 'no comfort weight for non-backpacks');
  }

  // ── 4. Unknown / empty input safety ──────────────────────────────────
  {
    assert.equal(det.detect(''), null, 'empty input → null');
    assert.equal(det.detect('   '), null, 'whitespace input → null');
    const unk = det.detect('Something Totally Unknown');
    assert.equal(unk.category, '', 'unrecognized name → no category');
    assert.equal(unk.brand, null, 'unrecognized name → no bogus brand (stopword guard)');
    assert.equal(unk.weightEstimateGrams, 0, 'unrecognized name → no weight estimate');
  }

  // ── 5. Legacy-shape parity (category / weightType / tags) ────────────
  {
    const rec = det.detect('Garmin inReach Mini 2');
    assert.equal(rec.category, 'Essentials 🧭', 'navigation category');
    assert.equal(rec.weightType, 0, 'default weight type');
    assert.deepEqual(norm(rec.tags), ['essentials', 'navigation'], 'navigation tags');
    assert.equal(det.detect('Sawyer Squeeze Water Filter').category, 'Cook & Hydration 🍳', 'hydration category');
    const trowel = det.detect('Deuce of Spades Trowel');
    assert.equal(trowel.category, 'Other 📦', 'cathole trowel files as hygiene, not repair');
    assert.equal(trowel.subCategory, 'Hygiene', 'cathole trowel subcategory is Hygiene');
    const toiletShovel = det.detect('Titanium Shovel Spade Toilet');
    assert.equal(toiletShovel.category, 'Other 📦', 'toilet shovel/spade files as hygiene');
    assert.equal(toiletShovel.subCategory, 'Hygiene', 'toilet shovel/spade subcategory is Hygiene');
    const tickCard = det.detect('Tick card');
    assert.equal(tickCard.category, 'Other 📦', 'tick card files as hygiene');
    assert.equal(tickCard.subCategory, 'Hygiene', 'tick card subcategory is Hygiene');
    assert.equal(det.detect('Enlightened Equipment Revelation Quilt').category, 'Sleep 🛌', 'quilt → sleep');
    assert.equal(det.detect('Zpacks Duplex Tent').category, 'Shelter ⛺', 'duplex → shelter');
    assert.equal(det.detect('Hyperlite Mountain Gear Southwest 3400').brand, 'Hyperlite Mountain Gear', 'HMG multi-word brand');
    assert.equal(det.detect('Mountain Laurel Designs Grace Tarp').brand, 'Mountain Laurel Designs', 'MLD brand');
    assert.equal(det.detect('Ursack Major Bear Bag').category, 'Essentials 🧭', 'Ursack bear protection category');
    assert.equal(det.detect('Titanium Spork').brand, null, 'Titanium is not guessed as a brand');
  }

  // ── 6. Subcategory parity (Auto-Fill must pick the dialog's sub) ────
  {
    assert.equal(det.detect('MSR Hubba Hubba 2 Tent').subCategory, 'Tent', 'tent → Shelter>Tent');
    assert.equal(det.detect('Zpacks Duplex Tent').subCategory, 'Tent', 'duplex → Shelter>Tent');
    assert.equal(det.detect('Therm-a-Rest NeoAir XLite NXT').subCategory, 'Pad', 'pad → Sleep>Pad');
    assert.equal(det.detect('Enlightened Equipment Revelation Quilt').subCategory, 'Bag', 'quilt → Sleep>Bag');
    assert.equal(det.detect('Patagonia Nano Puff Jacket').subCategory, 'Active Layer', 'puff jacket → Clothing>Active Layer');
    // Eyewear is a CLOTHING accessory, not an anonymous item: without this the
    // import left the row with no subcategory and the pack captioned it
    // "Accessory · Detail" (user report: Red Sunglasses).
    assert.equal(det.detect('Red Sunglasses').subCategory, 'Head', 'sunglasses → Clothing>Head (eyewear is headwear)');
    assert.equal(det.detect('Blue Hat Bennie - Merino').subCategory, 'Head', 'a beanie files as Clothing>Head');
    assert.equal(det.detect('Camouflage Balaclava Hat').subCategory, 'Head', 'a balaclava is headwear');
    assert.equal(det.detect('Merino Buff').subCategory, 'Neck', 'a buff files as Clothing>Neck');
    assert.equal(det.detect('Neck Gaiter').subCategory, 'Neck', 'a neck gaiter is neckwear, not footwear');
    assert.equal(det.detect('Polarized Shades').subCategory, 'Head', 'shades are the same filing target');
    assert.equal(det.detect('Ski Goggles').subCategory, 'Head', 'goggles are worn eyewear too');
    assert.equal(det.detect('Sawyer Squeeze Water Filter').subCategory, 'Filter', 'filter → Cook & Hydration>Filter');
    assert.equal(det.detect('Nitecore NU25 Headlamp').subCategory, 'Headlamp', 'headlamp → Essentials>Headlamp');
    assert.equal(det.detect('Garmin inReach Mini 2').subCategory, 'Navigation', 'inReach → Essentials>Navigation');
    // Backpack-as-gear: a real backpack resolves to the dedicated
    // 'Backpack 🎒' main category (no subs) so the dialog opens the Backpack
    // Specs drawer with the category itself (docs/backpack-gear-feature.md).
    assert.equal(det.detect('Osprey Exos 58 Backpack').subCategory, 'Pack', 'backpack → Backpack>Pack');
    assert.equal(det.detect('Osprey Exos 58 Backpack').category, 'Backpack 🎒', 'backpack → Backpack category');
    assert.equal(det.detect('Osprey Exos 58 Backpack').isBackpack, true, 'backpack flagged isBackpack');
    // Fringe pack-like items stay generic (no Backpack category) — fanny
    // packs, pack liners and packable items are NOT backpacks.
    assert.equal(det.detect('Hip Sack Fanny Pack').subCategory, '', 'fanny pack has no Pack sub');
    assert.equal(det.detect('Sea to Summit Pack Liner').subCategory, 'Pack Liner', 'pack liner → Backpack>Pack Liner');
    assert.equal(det.detect('Sea to Summit Pack Liner').category, 'Backpack 🎒', 'pack liner files under Backpack');
    assert.equal(det.detect('Osprey Rain Cover 35L').subCategory, 'Waterproof Cover', 'rain cover → Backpack>Waterproof Cover');
    assert.equal(det.detect('Osprey Rain Cover 35L').category, 'Backpack 🎒', 'rain cover files under Backpack');
    assert.equal(det.detect('Packable Daypack').isBackpack, true, 'packable DAYPACK still a backpack (name keyword wins)');
    // A PRODUCT NAMED AFTER THE PACK IT BELONGS TO IS NOT THE PACK (user report
    // 2026-12-10: "it shows that it is in the PACK subcategory but it is not
    // true; it is in the pack liner subcategory"). The backpack rule ran first,
    // so the word "Backpack" at the front claimed a rain cover — and with
    // `isBackpack` came a comfort load the cover does not have.
    assert.equal(det.detect('Backpack Naturehike - Rain Cover').subCategory, 'Waterproof Cover',
      'a rain cover that names its pack is still a cover');
    assert.ok(!det.detect('Backpack Naturehike - Rain Cover').isBackpack,
      'and it is not a backpack, so it gets no Specs drawer');
    assert.equal(det.detect('Backpack Naturehike - Pack Liner').subCategory, 'Pack Liner',
      'the same for a liner that names its pack');
    // …and a REFUSE bag named after its pack is Backpack › Other, never
    // Essentials (section 1e-iii).
    assert.equal(det.detect('Backpack Naturehike 40L').subCategory, 'Pack',
      'while a real pack still files as the pack');
  }

  // ── 7. Best-For Temp & Activity auto-inference ───────────────────────
  {
    assert.equal(det.detect('Patagonia Down Jacket').bestForTemp, 'range_lt0;range0_2', 'down jacket → freezing bands');
    assert.equal(det.detect('Outdoor Research Sun Hoodie').bestForTemp, 'range12_15;range15_18;range_gt18', 'sun hoodie → warm bands');
    assert.equal(det.detect('Patagonia R1 Grid Fleece').bestForTemp, 'range2_5;range5_8;range8_12', 'fleece → mid-range bands');
    assert.equal(det.detect('Enlightened Equipment 30F Sleeping Bag').bestForTemp, 'range0_2;range2_5;range5_8;range8_12', 'sleeping bag → 3-season bands');
    assert.equal(det.detect('Hoka Speedgoat Trail Running Shoes').bestForActivity, 'running;hiking;walk', 'trail running shoes → running/hiking');
    assert.equal(det.detect('Rapha Cycling Jersey').bestForActivity, 'cycling', 'cycling jersey → cycling');
    assert.equal(det.detect('Black Diamond Trekking Poles').bestForActivity, 'hiking;walk', 'trekking poles → hiking/walk');
    assert.equal(det.detect('Petzl Climbing Helmet').bestForActivity, 'climbing;hiking', 'climbing helmet → climbing/hiking');
    assert.equal(det.detect('Sawyer Squeeze Water Filter').bestForActivity, 'any', 'water filter → any activity');

    // Explicit signals in the row's own words win over the name heuristics
    // (user request): a stated comfort range and a stated activity are what
    // the item is actually for.
    assert.equal(det.detect('Down bag. Comfort zone: 11º to 6º').bestForTemp,
      'range5_8;range8_12', 'a stated comfort range wins over the name heuristic');
    assert.equal(det.detect('Sleeping bag comfort in temp. from 5°C to -5°C').bestForTemp,
      'lt0;range0_2;range2_5', 'a descending comfort range is read in either order');

    // A MODEL NUMBER is not a temperature range (user report 2026-11-23: this
    // exact row imported as 5–20 °C). "MT100 -5º" was read as "100 to 5 °C" —
    // the minus sign of the real rating doubled as a range separator — so the
    // import spanned every band between the model number and the rating.
    assert.equal(det.detect('Yellow Synthetic Decathlon Down Jacket Collapsable Puff MT100 -5º').bestForTemp,
      'lt0', 'a model number does not turn a lone -5º rating into a 5–20°C range');
    assert.equal(det.tempBandsFor('Puff MT100 -5º'), 'lt0',
      'the parser rejects an implausible endpoint instead of spanning to it');
    assert.equal(det.tempBandsFor('Gloves 2-20°C'), 'range2_5;range5_8;range8_12;range12_15;range15_18',
      'a real hyphen range is still read as a full range');    assert.equal(det.detect('Warm hoody [<3º]').bestForTemp,
      'lt0;range0_2;range2_5', 'a one-sided cold rating spans the colder bands');
    assert.equal(det.detect('Sun shirt [>10º]').bestForTemp,
      'range8_12;range12_15;range15_18;gt18', 'a one-sided warm rating spans the warmer bands');
    // 18–20 is its own band: 19°C is the window, 20°C is the first degree of
    // >20. Folding the window into gt18 gave a 2–20°C glove a "21°C+" chip it
    // had never earned (user report 2026-11-23: "21°C+ gloves???!").
    assert.equal(det.tempBandsFor('19°C'), 'range15_18', '19°C is the 18–20 window, not >20');
    assert.equal(det.tempBandsFor('20°C'), 'range15_18', '20°C is the first degree of the >20 band');
    assert.equal(det.tempBandsFor('2–20°C'),
      'range2_5;range5_8;range8_12;range12_15;range15_18',
      'a range stated with the unit once stops at 18–20 — it never claims >20');
    assert.equal(det.tempBandsFor('2°C to 20°C'),
      'range2_5;range5_8;range8_12;range12_15;range15_18',
      'the same range written out reads the same');
    assert.equal(det.detect('Gloves rated 2–20°C').bestForTemp.indexOf('gt18'), -1,
      'importing a 2–20°C glove never stores a 21°C+ chip');

    // Backpack-as-gear: the size the name states IS the capacity, and the
    // comfort load derives from it (user report 2026-11-23: a "Foldable Bag
    // Backpack Black Decathlon 5L" imported with empty Capacity / Comfort
    // chips).
    const pack = det.detect('Foldable Bag Backpack Black Decathlon 5L');
    assert.equal(pack.isBackpack, true, 'a foldable bag backpack is still a backpack');
    assert.equal(pack.capacityL, 5, 'the stated 5L is the capacity');
    assert.equal(pack.comfortWeightG, 2000, 'comfort load derives from the capacity (5 L × 0.25 kg, floored at 2 kg)');
    assert.equal(pack.weightEstimateGrams, 360, 'shell weight derives from the capacity (~22 g/L + 250 g)');
    assert.equal(det.detect('Rated to 0°C sleeping bag').bestForTemp, 'range0_2',
      'a single comfort reading maps to the band containing it');
    assert.equal(det.detect('Running shirt').bestForActivity, 'running;hiking;walk',
      'an activity word in the name fills bestForActivity');
    assert.equal(det.detect('Bikepacking jersey').bestForActivity, 'cycling',
      'the activity word is emitted as the app id, not as prose');
    assert.equal(det.tempBandsFor('11º to 6º'), 'range5_8;range8_12',
      'tempBandsFor exposes the parser for an import column');
    assert.equal(det.tempBandsFor('any'), null, 'a non-temperature value is left alone');
    assert.equal(det.activitiesFor('Trail running'), 'running',
      'activitiesFor exposes the parser for an import column');
    // The vocabulary is closed (walk / hiking / cycling / running): detection
    // must never invent a fifth activity the pickers cannot render.
    assert.equal(det.activitiesFor('camping trip'), null,
      'camping is not canonical — never emitted as an activity');
    assert.equal(det.activitiesFor('climbing'), null,
      'climbing is not canonical either — the import maps or drops it');

    // Weight type and waterproofing are stated properties too.
    assert.equal(det.detect('Merino T-Shirt').waterproof, false, 'a plain garment is not waterproof');
    const wp = det.detect('Waterproof Hardshell Jacket');
    assert.equal(wp.waterproof, true, 'a waterproof construction is detected');
    assert.ok(wp.tags.indexOf('waterproof') !== -1, '…and carried as the tag the closet filters on');
    assert.equal(det.detect('Rain Shell, carried in pack').weightType, 0,
      'an expressed carry intent overrides the clothing default');
    assert.equal(det.detect('Sleeping bag, worn weight').weightType, 1,
      'an expressed worn intent overrides the sleep default');
    assert.equal(det.detect('Fuel canister, consumable').weightType, 2,
      'an expressed consumable intent wins');
  }

  // ── Dental/wash kit and personal electronics have their own sections ──
  // Both used to be claimed by neighbouring rules: a toothbrush matched the
  // First Aid regex (so a CSV import put it beside the bandages) and a
  // Bluetooth headband matched nothing, so it fell to whatever the file's own
  // group heading mapped to (user reports 2026-11-22).
  {
    const brush = det.detect('UL toothbrush');
    // Personal care moved out of Essentials into Other (user request 2026-11-26).
    assert.equal(brush.category, 'Other 📦', 'a toothbrush is Other-category gear');
    assert.equal(brush.subCategory, 'Hygiene', '…filed in the Hygiene/dental section, not First Aid');
    assert.equal(det.detect('Toothpaste tablets').subCategory, 'Hygiene', 'toothpaste files there too');
    assert.equal(det.detect('Dental floss').subCategory, 'Hygiene', 'so does floss');
    assert.equal(det.detect('Bandage').subCategory, 'First Aid', 'a bandage stays First Aid');

    const shades = det.detect('Red Sunglasses');
    assert.equal(shades.category, 'Clothing 🧥', 'sunglasses are a clothing accessory');
    assert.equal(shades.subCategory, 'Head', '…under Head, beside the cap and the beanie');

    const buds = det.detect('White Bluetooh Earphones');
    assert.equal(buds.category, 'Other 📦', 'earphones are personal electronics');
    assert.equal(buds.subCategory, 'Electronics', '…filed under Other>Electronics');
    const band = det.detect('HeadBand With Speaker Bluetooh');
    assert.equal(band.subCategory, 'Electronics', 'a Bluetooth headband with a speaker does too');
    assert.notEqual(det.detect('Headlamp').subCategory, 'Electronics',
      'but a headlamp stays the Essentials power row');
  }

  // Descriptive tags: color, foldable/packable, sleeveless are extracted from name.
  {
    const wb = det.detect('Dark Blue Kiprun Wind 900 UL Windbreaker running jacket foldable Decathlon');
    assert.equal(wb.category, 'Clothing 🧥', 'windbreaker detected as clothing');
    assert.equal(wb.subCategory, 'Shell', 'windbreaker filed under Shell');
    assert.ok(wb.tags.indexOf('foldable') !== -1, 'foldable extracted as tag');
    assert.ok(wb.tags.indexOf('blue') !== -1, 'blue color extracted as tag');
    const sl = det.detect('Sleeveless running shirt');
    assert.ok(sl.tags.indexOf('sleeveless') !== -1, 'sleeveless extracted as tag');
  }

  // Generic bags should not be misclassified as tents/shelter.
  {
    const bikeBag = det.detect('Bike Decathlon Black Bag 35l');
    assert.equal(bikeBag.category, 'Other 📦', 'generic bike bag is Other, not tent');
    const bottleBag = det.detect('Bike Bottle Bag');
    assert.equal(bottleBag.category, 'Other 📦', 'generic bottle bag is Other, not tent');
  }

  // Shelter subcategory detection.
  {
    const stakes = det.detect('Tent Stakes - Orange Stakes UL 1x');
    assert.equal(stakes.category, 'Shelter ⛺', 'stakes are shelter');
    assert.equal(stakes.subCategory, 'Stakes', 'stakes filed under Stakes');
    const footprint = det.detect('Lanshan 1 PRO tent Polycro - Plastic footprint');
    assert.equal(footprint.subCategory, 'Groundsheet', 'polycro footprint is Groundsheet');
    assert.equal(det.detect('Lanshan 1 PRO tent Footprint').subCategory, 'Groundsheet', 'footprint is Groundsheet');
    const tarp = det.detect('Tarp Camo - Poncho 3 in 1 - 230x15');
    assert.equal(tarp.category, 'Shelter ⛺', 'tarp poncho is shelter');
    assert.equal(tarp.subCategory, 'Tarp', 'tarp poncho filed as Tarp');
    assert.equal(det.detect('Bag - Tent Stakes + Spade').subCategory, 'Stakes', 'stakes bag filed as Stakes');
    assert.equal(det.detect('Bag - Cords and Guylines').subCategory, 'Stakes', 'guylines filed as Stakes');
  }

  // Sleep liner is an accessory, not a bag.
  {
    const liner = det.detect('AEGISMAX Thermolite Warm 5 Degrees Celsius Sleeping Bag Liner');
    assert.equal(liner.category, 'Sleep 🛌', 'sleeping bag liner is Sleep');
    assert.equal(liner.subCategory, 'Accessories', 'sleeping bag liner is Accessories');
  }

  // Pillows and seating mats are Sleep accessories.
  {
    assert.equal(det.detect('Pillow Pad Ultra-light Portable Camping Inflatable').subCategory, 'Accessories', 'inflatable pillow is Sleep Accessories');
    assert.equal(det.detect('Pillow DIY with clothing').subCategory, 'Accessories', 'DIY pillow is Sleep Accessories');
    assert.equal(det.detect('Camping Pillow').subCategory, 'Accessories', 'camping pillow is Sleep Accessories');
    assert.equal(det.detect('Camo foldable mat seating').subCategory, 'Accessories', 'seating mat is Sleep Accessories');
    assert.equal(det.detect('Blue foldable mat seating').subCategory, 'Accessories', 'seating mat is Sleep Accessories');
  }

  // Dog/pet items file under Companion, not by object shape.
  {
    const dog = det.detect('Dog - Blue waterproof and windbreaker');
    assert.equal(dog.category, 'Companion 🐕', 'dog windbreaker is Companion');
    assert.equal(dog.subCategory, 'Dog Gear', 'dog windbreaker is Dog Gear');
    const foodBag = det.detect('Dog - Food bag');
    assert.equal(foodBag.category, 'Companion 🐕', 'dog food bag is Companion');
    assert.equal(foodBag.subCategory, 'Dog Gear', 'dog food bag is Dog Gear');
  }

  // Poles subcategory and electronics pump/powerbank detection.
  {
    assert.equal(det.detect('Ultralight Carbon Trekking Poles').category, 'Essentials 🧭', 'trekking poles are Essentials');
    assert.equal(det.detect('Ultralight Carbon Trekking Poles').subCategory, 'Poles', 'trekking poles filed under Poles');
    assert.equal(det.detect('Camping Electric Pump Essentials').category, 'Other 📦', 'electric pump is Other');
    assert.equal(det.detect('Camping Electric Pump Essentials').subCategory, 'Electronics', 'electric pump is Electronics');
    assert.equal(det.detect('Small battery pack - powerbank').category, 'Other 📦', 'battery pack/powerbank is Other');
    assert.equal(det.detect('Small battery pack - powerbank').subCategory, 'Electronics', 'battery pack/powerbank is Electronics');
  }

  // Sleep clothing is Sleep gear, not daywear (user report 2026-12-10:
  // "missing sleep bottoms"). The detector filed a "Thermal Sleep Leggings" as
  // Clothing > Bottoms because 'leggings' fired before the word Sleep, so the
  // pair a reader added from the pack's own recommendation never answered the
  // Sleep requirement it was added for.
  {
    const leggings = det.detect('Thermal Sleep Leggings');
    assert.equal(leggings.category, 'Sleep 🛌', 'sleep leggings are Sleep, not Clothing');
    assert.equal(leggings.subCategory, 'Bottoms', 'and land in the Bottoms sub');
    assert.equal(det.detect('Sleep Shorts').subCategory, 'Bottoms', 'sleep shorts too');
    assert.equal(det.detect('Thermal Sleep Top').subCategory, 'Top', 'the sleep top files as Top');
    assert.equal(det.detect('Light Sleep Tee').subCategory, 'Top', 'and a sleep tee is no daywear tee');
    assert.equal(det.detect('Sleep Mask / Earplugs').subCategory, 'Accessories',
      'the sleep mask is a Sleep accessory');
    assert.equal(det.detect('Merino Leggings').category, 'Clothing 🧥',
      'daywear leggings without the word Sleep are untouched');

    // The stored rows the old rule wrote are refiled — the same narrow heal the
    // pack-accessory rows get, and only for a name that says Sleep.
    const items = [
      { name: 'Thermal Sleep Leggings', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', weight: 160 },
      { name: 'Merino Leggings', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Bottoms', weight: 140 },
    ];
    assert.equal(det.repairTextRefiledRows(items), true, 'the misfiled sleep bottom is repaired');
    assert.equal(items[0].category, 'Sleep 🛌', 'the pair moves to Sleep');
    assert.equal(items[0].subcategory, 'Sleep 🛌>Bottoms', 'under its own sub');
    assert.equal(items[0].weight, 160, 'its own weight is untouched');
    assert.equal(items[1].category, 'Clothing 🧥', 'daywear leggings are left exactly as they are');
    assert.equal(det.repairTextRefiledRows(items), false, 'a second pass is a no-op');
  }

  // ── 1h. A device mount keeps no isBackpack flag ─────────────────────
  // User report 2026-12-10: a "Backpack Camera Holder Clip" filed Other >
  // Electronics was listed as the trip's PACK. The flag is DERIVED from the
  // name by the edit dialog, so the word 'backpack' wrote `isBackpack: true`
  // onto a 70 g clip; the category was already right, which is why the refile
  // below never ran and the stale flag survived. (The predicate is the
  // taxonomy's; this stub stands in for it — the real one is tested in
  // GearTaxonomy.tests.js.)
  {
    const taxStub = {
      isDeviceAccessoryName: (n) => /\b(cameras?|phones?|gps|bottles?)\b/i.test(String(n))
        && /\b(holders?|clips?|mounts?|brackets?)\b/i.test(String(n)),
    };
    const d = loadService(null, { GearTaxonomy: taxStub });
    const rows = [{
      name: 'Backpack Camera Holder Clip', category: 'Other 📦',
      subcategory: 'Other 📦>Electronics', isBackpack: true, weight: 70,
    }];
    assert.equal(d.repairTextRefiledRows(rows), true,
      'the stale isBackpack flag on a device mount is cleared');
    assert.equal(rows[0].isBackpack, undefined, 'no flag is left on the row');
    assert.equal(rows[0].category, 'Other 📦', 'its filing is untouched — it was already right');
    assert.equal(rows[0].subcategory, 'Other 📦>Electronics', 'and its subcategory with it');
    assert.equal(rows[0].weight, 70, 'nor is its weight touched');
    assert.equal(d.repairTextRefiledRows(rows), false, 'a second pass is a no-op');

    const packs = [{ name: 'Osprey Exos 58 Backpack', category: 'Backpack 🎒', subcategory: 'Backpack 🎒>Pack', isBackpack: true }];
    assert.equal(d.repairTextRefiledRows(packs), false, 'a real pack is never touched');
    assert.equal(packs[0].isBackpack, true, '…its flag stays exactly as it was');
  }

  console.log('gear-detection.tests.js: all assertions passed');
}

if (require.main === module) run();

