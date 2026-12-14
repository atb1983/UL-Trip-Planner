/**
 * GearTaxonomy.tests.js — unit tests for the canonical gear category taxonomy
 * (src/services/GearTaxonomy.mjs).
 *
 * Covers: category normalization (legacy/emoji-suffixed/renamed labels),
 * the Sleep→Shelter reclassification of legacy tent data, and the
 * label/icon/color/storage-id resolvers (including the unknown-category
 * raw-label pass-through).
 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadTaxonomy(icons) {
  const source = fs.readFileSync(path.join(__dirname, 'GearTaxonomy.mjs'), 'utf8')
    .replace(/^\s*export\s+[^;]+;\s*$/gm, '');
  const window = icons ? { UL_ICONS: icons } : {};
  window.window = window;
  const sandbox = { window, console };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'GearTaxonomy.mjs' });
  return window.GearTaxonomy;
}

function run() {
  const t = loadTaxonomy();
  assert.ok(t, 'window.GearTaxonomy bridge is set');

  const norm = (v) => JSON.parse(JSON.stringify(v));

  // ── normalizeCategory ───────────────────────────────────────────────
  assert.equal(t.normalizeCategory('Clothing 🧥'), 'Clothing', 'emoji-suffixed key → bare key');
  assert.equal(t.normalizeCategory('Clothing'), 'Clothing', 'bare key is canonical');
  assert.equal(t.normalizeCategory('Nutrition 🍳'), 'Cook & Hydration', 'renamed Nutrition → Cook & Hydration');
  assert.equal(t.normalizeCategory('Nutrition'), 'Cook & Hydration', 'bare legacy Nutrition → Cook & Hydration');
  assert.equal(t.normalizeCategory('Cook'), 'Cook & Hydration', 'legacy Cook → Cook & Hydration');
  assert.equal(t.normalizeCategory('Cook & Hydration'), 'Cook & Hydration', 'new label is canonical');
  assert.equal(t.normalizeCategory('Shelter'), 'Shelter', 'Shelter is canonical');
  assert.equal(t.normalizeCategory('Sleep 🛌'), 'Sleep', 'emoji-suffixed Sleep');
  assert.equal(t.normalizeCategory('Essentials 🧭'), 'Essentials', 'emoji-suffixed Essentials');
  assert.equal(t.normalizeCategory('Companion 🐕'), 'Companion', 'emoji-suffixed Companion');
  assert.equal(t.normalizeCategory('01. Clothing - Layer 1 (Thermal)'), 'Clothing', 'numbered fixture key strips prefix');
  assert.equal(t.normalizeCategory('Footwear'), 'Footwear', 'unknown label stays raw (no misleading merge)');
  assert.equal(t.normalizeCategory(''), 'Other', 'empty label → Other');

  // ── resolveCategory (Sleep→Shelter reclassification) ───────────────
  assert.equal(t.resolveCategory({ category: 'Sleep', name: 'Quilt' }), 'Sleep', 'sleep bag stays Sleep');
  assert.equal(t.resolveCategory({ category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Tent' }), 'Shelter', 'legacy Sleep>Tent → Shelter');
  assert.equal(t.resolveCategory({ category: 'Sleep', name: 'Zpacks Duplex Tent' }), 'Shelter', 'tent name → Shelter');
  assert.equal(t.resolveCategory({ category: 'Sleep', subcategory: 'Sleep 🛌>Pad' }), 'Sleep', 'sleep pad stays Sleep');
  assert.equal(t.resolveCategory({ category: 'Shelter', name: 'DCF Tarp' }), 'Shelter', 'shelter category stays Shelter');

  // ── resolvers ───────────────────────────────────────────────────────
  assert.equal(t.label('Nutrition'), 'Cook & Hydration', 'label resolves renamed key');
  assert.equal(t.label('Footwear'), 'Footwear', 'unknown label passes through raw');
  assert.equal(t.icon('Shelter'), '⛺', 'Shelter icon');
  assert.equal(t.icon('Essentials'), '🧭', 'Essentials icon canonical (🧭)');
  assert.equal(t.icon('Unknown Category'), '📦', 'unknown icon → box fallback');

  // Chrome marks: the emoji above stays the STORAGE vocabulary, while these
  // names resolve through the shared stroke registry. With no UL_ICONS loaded
  // (this first sandbox) they answer '' so every caller can keep its fallback.
  assert.equal(t.iconSvg('Clothing'), '', 'no registry → no SVG (caller keeps its emoji fallback)');
  assert.equal(t.iconName('Clothing'), 'svgShirt', 'Clothing names the shirt mark');
  assert.equal(t.iconName('Nutrition 🍳'), 'svgFlame', 'renamed category resolves through normalizeCategory');
  assert.equal(t.subIconName('Shelter', 'Tent'), 'svgCamp', 'Shelter>Tent names the camp mark');
  assert.equal(t.subIconName('Essentials', 'First Aid'), 'svgBandage', 'Essentials>First Aid names the bandage mark');
  // Head and Neck are INDEPENDENT accessory subs: each has its own mark, and
  // the two must never collapse back onto the shared tag glyph.
  assert.equal(t.subIconName('Clothing', 'Head'), 'svgBeanie', 'Clothing>Head names the beanie mark');
  assert.equal(t.subIconName('Clothing', 'Neck'), 'svgScarf', 'Clothing>Neck names the scarf mark');
  // Distinct marks per filing role (user request 2026-11-25): the picker used
  // to draw four glyphs across eleven Clothing pills.
  assert.equal(t.subIconName('Clothing', 'Bottoms'), 'svgPants', 'Bottoms names the trouser mark');
  assert.equal(t.subIconName('Clothing', 'Gloves'), 'svgMitten', 'Gloves names the mitten mark');
  assert.equal(t.subIconName('Clothing', 'Shell'), 'svgShell', 'Shell names the shell-jacket mark');
  assert.equal(t.subIconName('Clothing', 'Shoes'), 'svgBoot', 'Shoes names the boot mark');
  assert.equal(t.subIconName('Clothing', 'Socks'), 'svgSock', 'Socks names the sock mark');
  assert.equal(t.subIconName('Clothing', 'Static'), 'svgPuffer', 'Static names the puffer mark');
  assert.equal(t.subIconName('Sleep', 'Accessories'), 'svgCarabiner', 'Accessories names the carabiner mark');
  assert.equal(t.subIconName('Clothing', 'Active Layer'), 'svgBaseLayer', 'Active Layer names the base-layer mark');
  assert.equal(t.subIconName('Clothing', 'Others'), 'svgTag', 'Others keeps the neutral tag mark');
  {
    const subs = ['Active Layer', 'Bottoms', 'Gloves', 'Head', 'Neck', 'Others', 'Shell', 'Shoes', 'Socks', 'Static'];
    const names = subs.map(function (s) { return t.subIconName('Clothing', s); });
    assert.equal(new Set(names).size, names.length,
      'every Clothing subcategory has its own canonical mark (got ' + names.join(', ') + ')');
  }

  const svgTax = loadTaxonomy({
    svgShirt: '<svg class="shirt"></svg>',
    svgFlame: '<svg class="flame"></svg>',
    svgCamp: '<svg class="camp"></svg>',
    svgBandage: '<svg class="bandage"></svg>',
    svgBeanie: '<svg class="beanie"></svg>',
    svgScarf: '<svg class="scarf"></svg>'
  });
  assert.equal(svgTax.iconSvg('Clothing 🧥'), '<svg class="shirt"></svg>', 'category chrome mark comes from UL_ICONS');
  assert.equal(svgTax.iconSvg('Cook & Hydration'), '<svg class="flame"></svg>', 'Cook & Hydration uses the flame mark');
  assert.equal(svgTax.subIconSvg('Shelter', 'Tent'), '<svg class="camp"></svg>', 'Tent sub mark comes from UL_ICONS');
  assert.equal(svgTax.subIconSvg('Essentials', 'First Aid'), '<svg class="bandage"></svg>', 'First Aid sub mark comes from UL_ICONS');
  assert.equal(svgTax.subIconSvg('Clothing', 'Head'), '<svg class="beanie"></svg>', 'Head renders the beanie mark');
  assert.equal(svgTax.subIconSvg('Clothing', 'Neck'), '<svg class="scarf"></svg>', 'Neck renders its own scarf mark (never the tag)');
  assert.equal(svgTax.storageId('Clothing'), 'Clothing 🧥', 'chrome marks never leak into the stored id');
  assert.equal(t.color('Cook & Hydration'), '#f472b6', 'Cook & Hydration color');
  assert.equal(t.color('Unknown Category'), '#94a3b8', 'unknown color → neutral fallback');

  // Subcategory tints (user request 2026-11-25): every sub borrows its OWN
  // category's hue and gets its own shade — a grading inside the family, not a
  // second palette. Deterministic, so every surface that asks paints the same
  // shade for the same sub.
  const _hueOf = (hex) => {
    const n = parseInt(String(hex).slice(1), 16);
    const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (!d) return 0;
    let h;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const _hueGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  const cSubs = t.subs('Clothing');
  const cShades = cSubs.map((s) => t.subColor('Clothing', s));
  assert.equal(new Set(cShades).size, cSubs.length, 'every Clothing subcategory has its own shade');
  assert.ok(cShades.every((c) => /^#[0-9a-f]{6}$/i.test(c)), 'shades are plain hex colours');
  const cBaseHue = _hueOf(t.color('Clothing'));
  assert.ok(cShades.every((c) => _hueGap(_hueOf(c), cBaseHue) <= 45),
    '…and every shade stays inside the category hue family');
  assert.equal(t.subColor('Clothing', 'Active Layer'), t.subColor('Clothing 🧥>Active Layer'),
    'a full Parent>Sub token resolves exactly like (category, sub)');
  assert.equal(t.subColor('Clothing', 'Not A Sub'), t.color('Clothing'),
    'an unknown sub answers the category colour, never a neighbour\'s hue');
  assert.equal(t.storageId('Shelter'), 'Shelter ⛺', 'storage id is emoji-suffixed');
  assert.equal(t.storageId('Cook & Hydration'), 'Cook & Hydration 🍳', 'storage id carries the icon');

  // ── order ───────────────────────────────────────────────────────────
  // A–Z, one rule for categories and subcategories (user request 2026-11-25).
  // Every surface reads its category order from this list — closet chips,
  // pack sections, checklist, optimizer rail, coverage matrix — so this pin is
  // the one that keeps them from drifting apart. Backpack still answers by the
  // letter B first, which is also why it is in the planned set (the engine
  // publishes a carry recommendation for every trip, and a category outside
  // `ORDER` cannot be rendered: the optimizer builds its columns from `subs`).
  assert.deepEqual(norm(t.ORDER.slice()), ['Backpack', 'Clothing', 'Companion', 'Cook & Hydration', 'Essentials', 'Other', 'Shelter', 'Sleep'],
    'canonical display order is A–Z');

  // Clothing subcategories are A–Z with "Other/Others" pinned last — this is the
  // SINGLE source of truth that GearOptimizerPanel, the Gear edit dialog and
  // GearPackWidget mirror, so a drift here reorders every surface.
  // NO general 'Accessories' sub (2026-11-30): every catalog `acc` row is
  // headwear, neckwear or eyewear, so the bucket was a column no requirement
  // and no recommendation could fill. Eyewear files as Head.
  assert.deepEqual(norm(t.subs('Clothing')),
    ['Active Layer', 'Bottoms', 'Gloves', 'Head', 'Neck', 'Shell', 'Shoes', 'Socks', 'Static', 'Others'],
    'Clothing subcategories ordered A–Z with Other/Others pinned last');
  assert.equal(t.subs('Clothing').indexOf('Accessories'), -1,
    'the retired general accessory bucket is not a Clothing subcategory');
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Accessories'), 'Clothing 🧥>Head',
    'a saved general accessory row reads as Head');
  assert.equal(t.normalizeSubcategory('Sleep 🛌>Accessories'), 'Sleep 🛌>Accessories',
    'the retirement is scoped to Clothing — Sleep still owns its own Accessories');
  // The renamed subcategory VALUE (user request: "rename it anywhere else we
  // still show Camp Layer"). The old token is DATA — it is on every item saved
  // before the rename — so it must keep normalizing, and the map that owns it
  // is this one (`SUBCATEGORY_ALIASES`), read by the display seams, the edit
  // dialog and the one-pass store migration alike.
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Camp Layer'), 'Clothing 🧥>Static',
    'a stored Camp Layer token normalizes to Static, parent preserved');
  assert.equal(t.normalizeSubcategory('Camp Layer'), 'Static', '...and so does a bare token');
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Static'), 'Clothing 🧥>Static', 'Static is idempotent');
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Shell'), 'Clothing 🧥>Shell',
    'a subcategory this taxonomy does not rename is untouched');
  // SPELLINGS the shelves publish under another case/number (user report
  // 2026-12-09: "we are missing the bottoms and pad subcategories"). The value
  // is DATA — an imported CSV column or an older build writes the singular —
  // and an unmatched value files the row into a group no surface lists, which
  // is exactly what a missing Bottoms/Pad shelf looks like while the closet
  // holds the items.
  assert.equal(t.normalizeSubcategory('Clothing 🧥>Bottom'), 'Clothing 🧥>Bottoms',
    'a singular Bottom files under the canonical Bottoms');
  assert.equal(t.normalizeSubcategory('Clothing 🧥>bottoms'), 'Clothing 🧥>Bottoms',
    'case alone never invents a second shelf');
  assert.equal(t.normalizeSubcategory('Sleep 🛌>Sleeping Pad'), 'Sleep 🛌>Pad',
    '"Sleeping Pad" is the Pad shelf, not a shelf of its own');
  assert.equal(t.normalizeSubcategory('Sleep 🛌>pad'), 'Sleep 🛌>Pad', '...and so is a lowercase pad');
  assert.equal(t.normalizeSubcategory('Sleep 🛌>Bottoms'), 'Sleep 🛌>Bottoms',
    'the parent decides a word two categories own — Sleep keeps its own Bottoms');
  assert.equal(t.normalizeSubcategory('Bottoms'), 'Bottoms',
    'a bare Bottoms is already canonical');
  assert.equal(t.normalizeSubcategory('Sleep 🛌>Mattress'), 'Sleep 🛌>Mattress',
    'a name this taxonomy does not publish still passes through unchanged');
  assert.equal(t.normalizeSubcategory(''), '', 'empty stays empty');
  assert.equal(t.normalizeSubcategoryValue(['Clothing 🧥>Camp Layer', 'Clothing 🧥>Shell']).join('|'),
    'Clothing 🧥>Static|Clothing 🧥>Shell', 'the array shape is preserved');
  assert.equal(t.normalizeSubcategoryValue('Clothing 🧥>Camp Layer;Sleep 🫌>Bag'),
    'Clothing 🧥>Static;Sleep 🫌>Bag', "the ';'-joined string shape is preserved");
  // A backpack is its own CATEGORY, not an Essentials subcategory (user
  // request: "Backpack has its own category called Backpack … remove the
  // Essentials > Backpack subcategory"). The legacy stored value still has to
  // resolve to it, and the descriptor is the one owner of its four facts.
  assert.ok(t.subs('Essentials').indexOf('Pack') === -1,
    'Essentials no longer offers a Pack subcategory');
  assert.equal(t.BACKPACK.key, 'Backpack', 'the Backpack category exists as its own key');
  assert.equal(t.BACKPACK.storageId, 'Backpack 🎒', 'and carries the stored (emoji-suffixed) form');
  assert.equal(t.BACKPACK.icon, '🎒', 'one owner for its icon…');
  assert.equal(t.BACKPACK.color, '#2dd4bf', '…and its colour');
  assert.equal(t.ORDER.indexOf('Backpack'), 0,
    'and it LEADS the engine-planned ORDER — a category outside ORDER cannot be planned for, and the pack is planned for every trip');
  assert.equal(t.ORDER.indexOf('Backpack'), t.BACKPACK.key === 'Backpack' ? 0 : -1,
    'the descriptor key and the ORDER entry are the same name');
  // The category entry READS the descriptor rather than restating it, so the
  // four facts have one owner — and the stored (emoji-suffixed) id resolves
  // through the enum instead of falling back to its own raw label, which is
  // what makes `label/icon/color/subs` reachable for a real closet row.
  assert.deepEqual(norm(t.subs('Backpack')),
    ['Pack', 'Pack Liner', 'Waterproof Cover', 'Other'],
    'the category declares the ONE subcategory a stored backpack carries (Pack), which is the optimizer\'s carry column');
  assert.equal(t.icon('Backpack'), t.BACKPACK.icon, 'the category icon is the descriptor icon');
  assert.equal(t.color('Backpack'), t.BACKPACK.color, '…the colour likewise');
  assert.equal(t.label('Backpack 🎒'), 'Backpack', 'the stored emoji-suffixed id resolves to the canonical label');
  assert.equal(t.icon('Backpack 🎒'), t.BACKPACK.icon, '…and its icon');
  assert.equal(t.color('Backpack 🎒'), t.BACKPACK.color, '…and its colour');
  assert.deepEqual(norm(t.subs('Backpack 🎒')),
    ['Pack', 'Pack Liner', 'Waterproof Cover', 'Other'], '…and its subs, A–Z with Other last');
  assert.equal(t.storageId('Backpack'), t.BACKPACK.storageId,
    'and the storage id the descriptor publishes is the one the enum computes');
  assert.equal(t.normalizeCategory('Backpack 🎒'), 'Backpack',
    'the stored category label normalizes onto the key (so the enum, not the raw string, answers)');
  // Still a category, not an Essentials sub — and the neighbours are untouched.
  // Since the pack owns its waterproofing (Pack / Pack Liner / Waterproof
  // Cover), a liner filed under Essentials resolves to the category that
  // publishes the sub — the same unique-owner rule that moves a mispaired
  // sunscreen. It is still NOT a backpack: `isBackpackSubcategory` stays
  // anchored, so the pack's own row is never stolen by its liner.
  assert.equal(t.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack Liner' }), 'Backpack',
    'a pack liner files under the Backpack category that publishes the sub');
  assert.equal(t.isBackpackSubcategory('Backpack 🎒>Pack Liner'), false,
    'but a liner is not a backpack');
  assert.equal(t.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' }), 'Backpack',
    'a legacy Essentials>Pack item resolves to the Backpack category');
  assert.equal(t.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Navigation' }), 'Essentials',
    '…while every other Essentials item stays Essentials');
  assert.equal(t.resolveCategory({ name: 'Osprey Aether 60', category: 'Essentials 🧭', isBackpack: true }), 'Backpack',
    'the explicit flag answers Backpack even with no sub');
  assert.equal(t.resolveCategory({ category: 'Backpack 🎒' }), 'Backpack',
    'a standalone Backpack category resolves to itself');
  // The anchored rule: a Companion 'Dog Pack' and an Essentials 'Pack Liner'
  // are NOT backpacks (the same exclusion the pack's own detector uses).
  assert.equal(t.isBackpackSubcategory('Companion 🐕>Dog Pack'), false,
    'a Dog Pack sub is not a backpack');
  assert.equal(t.isBackpackSubcategory('Essentials 🧭>Pack Liner'), false,
    'a Pack Liner sub is not a backpack');
  assert.equal(t.isBackpackSubcategory('Essentials 🧭>Pack'), true,
    'the Pack sub itself is');
  assert.deepEqual(norm(t.subs('Shelter')),
    ['Bivy', 'Groundsheet', 'Stakes', 'Tarp', 'Tent', 'Others'],
    'Shelter subs are A–Z, Footprint is gone from them, and Others is the catch-all the list pins last');
  // ── SLEEP'S CANONICAL ORDER IS PHYSICAL, NOT A–Z ─────────────────────
  // User report 2026-12-11: "make sure the subcategories are shown in the right
  // order (canonical order)". Sleep rendered Accessories, Bag, Bottoms, Pad,
  // Top — alphabetical — so the pack drew the eye mask above the pad. The
  // ladder is the ENGINE's (GearKit's sleep layer map): what you lie on, what
  // you sleep in, what you wear in it, then the extras.
  // Compared as a STRING: the module is evaluated in a vm sandbox, so its
  // arrays come from another realm and a deepStrictEqual against a local array
  // fails on the prototype even when the contents are identical.
  assert.equal(t.subs('Sleep').join('|'), 'Pad|Bag|Top|Bottoms|Accessories',
    'Sleep publishes the physical ladder (pad → bag → top → bottoms → accessories), got '
      + JSON.stringify(t.subs('Sleep')));
  // The READER must not re-sort it: `subs()` returned A–Z for every category
  // once, which silently overwrote this order on every surface at the same
  // time (fixing the array alone changed nothing on screen).
  assert.equal(t.subs('Sleep')[0], 'Pad',
    'the reader returns the authored order, not an A–Z re-sort');
  // …and the rest stay A–Z with "Other" last, the invariant the reader used to
  // enforce for all of them. Authored order still has to BE that order.
  (t.ORDER || []).forEach(function (cat) {
    if (cat === 'Sleep') return;
    const got = t.subs(cat);
    const want = got.slice().sort(function (a, b) {
      const aOther = /^others?$/i.test(String(a));
      const bOther = /^others?$/i.test(String(b));
      if (aOther !== bOther) return aOther ? 1 : -1;
      return String(a).localeCompare(String(b), 'en', { sensitivity: 'base' });
    });
    assert.equal(got.join('|'), want.join('|'),
      cat + ' subs stay A–Z with Other last: ' + JSON.stringify(got));
  });

  // Footprint retired INTO Groundsheet (a footprint and a groundsheet are one
  // `ground` role), so an already-saved value still reads and still saves as
  // something the surfaces render — it is migrated, never stranded (AGENTS
  // §4.3: never silently rename a user data key, and never drop one).
  assert.equal(t.subs('Shelter').indexOf('Footprint'), -1,
    'Shelter publishes no Footprint subcategory');
  assert.equal(t.normalizeSubcategory('Shelter ⛺>Footprint'), 'Shelter ⛺>Groundsheet',
    'a stored Shelter>Footprint reads as Groundsheet');
  assert.equal(t.normalizeSubcategory('Footprint'), 'Groundsheet',
    '…from the bare sub name too');
  assert.equal(t.normalizeSubcategoryValue(['Shelter ⛺>Footprint', 'Shelter ⛺>Stakes']).join('|'),
    'Shelter ⛺>Groundsheet|Shelter ⛺>Stakes',
    '…and the one-pass store migration rewrites the array shape');
  assert.equal(t.normalizeSubcategory('Shelter ⛺>Groundsheet'), 'Shelter ⛺>Groundsheet',
    'the alias is idempotent — a migrated row does not drift on a second pass');
  assert.equal(t.resolveCategory({ name: 'Tent Footprint', category: 'Shelter', subcategory: 'Shelter ⛺>Footprint' }),
    'Shelter', 'an item NAMED a footprint still resolves to Shelter');

  // ── 'Nutrition' retired as a published subcategory ──────────────────
  // Same shape of change as Footprint, for the same reason (user request:
  // "remove nutrition"): 'Nutrition' and 'Food' named ONE job — the closet's
  // Food column, `GearKit.layerFor`'s `food` role and the pack's Food Rations
  // row answer for either — so the row offered two filing targets for one
  // role. And the same contract follows: the value is DATA written onto every
  // gear item, so it MIGRATES instead of being dropped.
  {
    const subs = t.subs('Cook & Hydration');
    assert.equal(subs.indexOf('Nutrition'), -1,
      'Cook & Hydration publishes no Nutrition subcategory (got ' + JSON.stringify(subs) + ')');
    assert.ok(subs.indexOf('Food') !== -1,
      '…and keeps Food, the surviving target for that role');
    assert.equal(t.normalizeSubcategory('Cook & Hydration 🍳>Nutrition'), 'Cook & Hydration 🍳>Food',
      'a stored Cook & Hydration>Nutrition reads as Food');
    assert.equal(t.normalizeSubcategory('Nutrition'), 'Food',
      '…from the bare sub name too');
    assert.equal(t.normalizeSubcategoryValue(['Cook & Hydration 🍳>Nutrition']).join('|'),
      'Cook & Hydration 🍳>Food',
      '…and the one-pass store migration rewrites the array shape the closet stores');
    assert.equal(t.normalizeSubcategory('Cook & Hydration 🍳>Food'), 'Cook & Hydration 🍳>Food',
      'the alias is idempotent — a migrated row does not drift on a second pass');
    // The CATEGORY rename is a separate, older migration and stays as it was:
    // a stored category of 'Nutrition 🍳' still resolves to Cook & Hydration,
    // which is what brings the retired sub value into the alias's reach.
    assert.equal(t.normalizeCategory('Nutrition 🍳'), 'Cook & Hydration',
      'the legacy category rename is untouched by the sub retirement');
  }

  // ── a subcategory that belongs to ANOTHER category ──────────────────
  // The reported defect (user: "in the gear checklist some elements aren't
  // shown in their right sections. after ankle liner socks (socks) the rest are
  // still showing under clothing … i.e. sunscreen"). Measured with
  // .freebuff/gp-sections2.cjs: a row stored as `Clothing 🧥 > Sun Protection`
  // rendered in the Clothing group with NO section — `_rowSub` matches only
  // that category's subs, so it fell to the flat tail, which paints right
  // after the last section (Socks → Shoes → orphan), while the Essentials
  // group's Sun Protection section was gone. Same shape, both directions.
  assert.equal(t.resolveCategory({ name: 'Sunscreen SPF50', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection' }), 'Essentials',
    'a Clothing-stored sunscreen resolves to the category that owns Sun Protection');
  assert.equal(t.resolveCategory({ name: 'Daily Sunscreen SPF50', category: 'Clothing', subcategory: 'Sun Protection' }), 'Essentials',
    '…from the bare keys too, not just the emoji storage ids');
  assert.equal(t.resolveCategory({ name: 'Headlamp', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Headlamp' }), 'Essentials',
    'the rule is the general form, not a sunscreen special case');
  assert.equal(t.resolveCategory({ name: 'Stove', category: 'Clothing', subcategory: 'Clothing 🧥>Stove' }), 'Cook & Hydration',
    '…and it crosses categories in the other direction');
  assert.equal(t.resolveCategory({ name: 'Bivy', category: 'Clothing', subcategory: 'Clothing 🧥>Bivy' }), 'Shelter',
    'a Clothing-stored bivy lands in Shelter');

  // Every canonical sub must be reachable by this rule EXCEPT the ones shared
  // between two categories — an anti-no-op floor. Without it, a resolver that
  // silently stopped matching reads exactly like a clean tree.
  const SHARED = ['Bottoms'];
  let reachable = 0;
  const unreachable = [];
  for (const cat of Object.keys(t.CATEGORIES)) {
    for (const sub of t.CATEGORIES[cat].subs) {
      const owners = Object.keys(t.CATEGORIES).filter((k) => t.subs(k).some((s) => s.toLowerCase() === sub.toLowerCase()));
      if (owners.length !== 1) continue;             // ambiguous → the rule must decline
      if (t.resolveCategory({ name: 'X', category: cat, subcategory: cat + '>' + sub }) === owners[0]) reachable++;
      else unreachable.push(cat + '>' + sub);
    }
  }
  const uniqueSubs = Object.keys(t.CATEGORIES)
    .flatMap((c) => t.CATEGORIES[c].subs)
    .filter((s) => !SHARED.includes(s)).length;
  assert.ok(uniqueSubs >= 20, 'the taxonomy still has a corpus to sweep (' + uniqueSubs + ' unique subs — is the enum truncated?)');
  assert.ok(reachable >= uniqueSubs - 2, 'every uniquely-owned subcategory resolves to its owner (' + reachable + '/' + uniqueSubs + ')');
  assert.deepEqual(unreachable, [], 'no uniquely-owned subcategory fails to resolve');

  // ── and the three rules that keep it a correction, not a guess ───────
  assert.equal(t.resolveCategory({ name: 'Base Shirt', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer' }), 'Clothing',
    'a sub that matches this category’s OWN subs never moves it');
  // AMBIGUITY has to be a stored sub that matches NONE of its OWN category's
  // subs and MORE THAN ONE other category's. A 'Bottoms' row stored under
  // Sleep does NOT test it — Sleep owns Bottoms, so the rule never runs (a
  // mutation of the unique-owner guard passes that row, which is how the
  // first version of this assertion read clean against a broken guard).
  assert.equal(t.resolveCategory({ name: 'Spare bottoms', category: 'Other', subcategory: 'Bottoms' }), 'Other',
    'Bottoms is owned by BOTH Clothing and Sleep, so the ambiguous case must decline, not pick one');
  assert.equal(t.resolveCategory({ name: 'Spare bottoms', category: 'Other', subcategory: 'Accessories' }), 'Other',
    '…and a RETIRED accessory token (Clothing dropped it; Sleep still owns it) must not decide a bare row');
  assert.equal(t.resolveCategory({ name: 'Odd extras', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Accessories' }), 'Shelter',
    '…for any storing category, not just Other');
  assert.equal(t.resolveCategory({ name: 'Sneaky Thing', category: 'Footwear', subcategory: 'Footwear>Shoes' }), 'Footwear',
    'a NON-canonical category is never merged into another group (legacy labels keep their own header)');
  assert.equal(t.resolveCategory({ name: 'Trail Runner', category: 'Clothing', subcategory: 'Clothing 🧥>Shoes' }), 'Clothing',
    'a Shoes row under Clothing stays Clothing (the reported layout for the healthy case)');
  assert.equal(t.resolveCategory({ name: 'No sub at all', category: 'Clothing' }), 'Clothing',
    'no subcategory → no re-filing (the field simply is not present)');
  assert.equal(t.resolveCategory({ name: 'Semi-joined', category: 'Clothing', subcategory: 'Clothing 🧥>Active Layer;Clothing 🧥>Sun Protection' }), 'Clothing',
    'a multi-valued sub that DOES match this category’s own subs is left alone');
  assert.equal(t.resolveCategory({ name: 'Array sub', category: 'Clothing', subcategory: ['Clothing 🧥>Sun Protection'] }), 'Essentials',
    'the stored subcategory may be an array of tokens — the rule reads it too');
  assert.equal(t.resolveCategory({ name: 'Solar', category: 'Essentials', subcategory: 'Essentials 🧭>Sun Protection' }), 'Essentials',
    'the correct stored pair still resolves to itself (the fix is idempotent)');
  assert.equal(t.resolveCategory({ name: 'Bag', category: 'Clothing', subcategory: 'Clothing 🧥>Pack' }), 'Backpack',
    'the backpack rule still wins over the general subcategory rule (its own check runs first)');
  // …and this is the case that DISCRIMINATES the two rules: 'Backpack' is the
  // legacy sub token `isBackpackSubcategory` answers true for, but it is NOT
  // the Backpack category's canonical sub ('Pack'), so the general rule alone
  // would leave the row in Essentials. With the pack checks removed the row
  // silently stops being a backpack — the exact defect those checks document.
  assert.equal(t.resolveCategory({ name: 'Ranch 40', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Backpack' }), 'Backpack',
    'the legacy Essentials>Backpack token still resolves to Backpack, which the general rule alone cannot see');

  // ── correctedCategoryPair — the WRITE side of the same rule ──────────
  // `resolveCategory` is the read answer; this is the stored pair that makes
  // every surface reading the raw label agree with it. The Gear Closet groups
  // from `_catLabel(item.category)` and the optimizer had its own copy of the
  // question, so a read-only fix left one row in three groups.
  const pair = (o) => norm(t.correctedCategoryPair(o));
  assert.deepEqual(pair({ name: 'Sunscreen', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Sun Protection' }),
    { category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Sun Protection' },
    'a mispaired sunscreen is stored under the category that owns its sub, and the sub is re-parented');
  assert.equal(pair({ name: 'Base Shirt', category: 'Clothing 🧥', subcategory: 'Clothing 🧥>Active Layer' }), null,
    'a correctly paired item is not rewritten (the heal must be dirty-detecting)');
  assert.equal(pair({ name: 'Spare bottoms', category: 'Other', subcategory: 'Bottoms' }), null,
    'the ambiguous case is not rewritten either — a heal must not guess where the read declines');
  assert.equal(pair({ name: 'Sneaky', category: 'Footwear', subcategory: 'Shoes' }), null,
    'a non-canonical category is never rewritten');
  // 'Hygiene' moved from Essentials to Other (user request 2026-11-26). The
  // generic unique-owner rule skips 'Other' on purpose, so the relocation is an
  // explicit rule — and the heal must REWRITE the pair, not just render around it.
  assert.deepEqual(pair({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Hygiene' }),
    { category: 'Other 📦', subcategory: 'Other 📦>Hygiene' },
    'a stale Essentials>Hygiene pair is re-parented to Other');
  assert.equal(t.resolveCategory({ category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Hygiene' }), 'Other',
    'and it READS as Other before the heal runs');
  assert.equal(pair({ name: 'Kestrel 48', category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Pack' }), null,
    'a pack row is left to the backpack heal (it drops the Pack sub; this must not re-parent it)');
  assert.equal(pair({ name: 'No sub', category: 'Clothing' }), null,
    'no subcategory → nothing to correct');
  assert.deepEqual(pair({ name: 'Multi', category: 'Clothing', subcategory: ['Clothing 🧥>Sun Protection', 'Clothing 🧥>Headlamp'] }),
    { category: 'Essentials 🧭', subcategory: ['Essentials 🧭>Sun Protection', 'Essentials 🧭>Headlamp'] },
    'an array subcategory stays an array, and every token is re-parented');
  assert.deepEqual(pair({ name: 'Joined', category: 'Clothing', subcategory: 'Clothing 🧥>Sun Protection;Clothing 🧥>Headlamp' }),
    { category: 'Essentials 🧭', subcategory: 'Essentials 🧭>Sun Protection;Essentials 🧭>Headlamp' },
    'a ;-joined subcategory string stays a ;-joined string');
  assert.equal(pair({ name: 'Half-own', category: 'Clothing', subcategory: 'Clothing 🧥>Sun Protection;Clothing 🧥>Shell' }), null,
    'a multi-valued sub that still contains one of THIS category’s own subs is left alone (same guard as the read rule)');
  assert.deepEqual(pair({ name: 'Bare token', category: 'Clothing', subcategory: 'Sun Protection' }),
    { category: 'Essentials 🧭', subcategory: 'Sun Protection' },
    'a bare (unprefixed) token has no parent to move, so it is carried over verbatim');
  // The pair and the read must NEVER disagree — that is the whole point of
  // deriving one from the other rather than restating the rule.
  for (const cat of Object.keys(t.CATEGORIES)) {
    for (const sub of t.CATEGORIES[cat].subs) {
      const owners = Object.keys(t.CATEGORIES).filter((k) => t.subs(k).some((s) => s.toLowerCase() === sub.toLowerCase()));
      if (owners.length !== 1) continue;
      const item = { name: 'X', category: cat, subcategory: cat + '>' + sub };
      assert.equal(t.resolveCategory(item), owners[0], 'read: ' + cat + '>' + sub + ' → ' + owners[0]);
      // 'Pack' is uniquely owned by Backpack, but the pair helper deliberately
      // declines it: a pack row is relocated by appDataStore's backpack heal
      // (which also drops the now-redundant 'Pack' sub), so re-parenting it
      // here would fight that pass. Pinned above instead of swept here.
      if (cat === 'Backpack' || owners[0] === 'Backpack') continue;
      const p = t.correctedCategoryPair(item);
      // A row stored under its OWN sub's owner is already correct, and "not
      // rewritten" is the ONLY right answer for it — asserting a pair there
      // would be asserting a rewrite of healthy data. The sweep's subject is
      // the mispaired row: stored under a category that does NOT own the sub.
      if (cat === owners[0]) {
        assert.equal(p, null, 'a correctly stored ' + cat + '>' + sub + ' is not rewritten');
        continue;
      }
      assert.ok(p && p.category === t.storageId(owners[0]),
        'the stored pair agrees with the read for ' + cat + '>' + sub + ' (got ' + JSON.stringify(p) + ')');
      assert.equal(t.normalizeCategory(p.category), owners[0],
        '…and the healed pair reads back as the same group the read rule chose');
    }
  }
// ── 'Mobile' is a SUB of its own, not a second Navigation row ────────────
  // The phone and the map are two DIFFERENT answers a trip can pack. Folding the
  // phone into 'Navigation' would make them compete for one recommendation slot
  // (both surfaces project one item per category::layer), so only one could ever
  // be advised. The sub is therefore load-bearing in three places at once: the
  // optimizer's matrix builds one column per sub, the pack groups one section
  // per sub, and the closet offers one sub-chip per sub. This asserts the sub
  // EXISTS, because the layer alone would pass every other test while leaving
  // the phone with no column, no section and no chip to render in.
  {
    const subs = t.subs('Essentials');
    assert.ok(subs.indexOf('Mobile') !== -1,
      'Essentials declares a Mobile subcategory (got ' + JSON.stringify(subs) + ')');
    assert.ok(subs.indexOf('Navigation') !== -1,
      '…and keeps Navigation — the map is a second answer, not the replaced one');
    assert.equal(t.resolveCategory({ category: 'Essentials', subcategory: 'Essentials>Mobile', name: 'iPhone' }), 'Essentials',
      'a phone filed under Mobile stays in Essentials');
    // 'Phone' was that sub's earlier NAME, not a second sub and not a removal:
    // the engine's `phone` role, its matrix column key and its classifier keys
    // are unchanged, so saved rows migrate onto the surviving pill instead of
    // landing on a subcategory no surface publishes (AGENTS §4.3).
    assert.equal(t.subs('Essentials').indexOf('Phone'), -1,
      'Essentials publishes no separate Phone sub — there is ONE target per role');
    assert.equal(t.normalizeSubcategory('Essentials 🧭>Phone'), 'Essentials 🧭>Mobile',
      'a stored `Essentials 🧭>Phone` reads as Mobile');
    assert.equal(t.normalizeSubcategory('Phone'), 'Mobile',
      '…from the bare sub name too');
    assert.equal(t.normalizeSubcategoryValue(['Essentials 🧭>Phone']).join('|'),
      'Essentials 🧭>Mobile',
      '…and the one-pass store migration rewrites the array shape the closet stores');
    assert.equal(t.normalizeSubcategory('Essentials 🧭>Mobile'), 'Essentials 🧭>Mobile',
      'the rename is idempotent — a migrated row does not drift on a second pass');
    // The ORDER is the reading order the matrix and the pack section render in,
    // and that order is A–Z (user request 2026-11-25), so the two answers are
    // adjacent only by alphabet, not by curation. What still has to hold is
    // that BOTH are published and that the list is sorted — the sub is what
    // gives each one its own column, section and chip.
    assert.deepEqual(subs.slice(), subs.slice().sort(function (a, b) {
      return String(a).localeCompare(String(b), 'en', { sensitivity: 'base' });
    }), 'Essentials subs are A–Z like every taxonomy list');
  }

  // ── classifyImportCategory — a foreign CSV's vocabulary ────────────────
  // A CSV names a row by the thing it is ('pants', '1-layer', 'stakes'), not
  // by our (category, subcategory) pair. Each rule must file it in the
  // canonical group the app already groups by, in the STORED shape
  // ('Parent>Sub'), and a value this table does not own must come back null so
  // the caller falls back to its detector and then to Other.
  {
    const pair = (raw, text) => {
      const p = t.classifyImportCategory(raw, text || '');
      return p ? (p.category + '|' + p.subcategory) : null;
    };
    const CL = 'Clothing 🧥';

    // Layers — the user's rule: 1-layer is the active layer, 2-layer static,
    // 3-layer the shell, and a combined label resolves to the outermost.
    assert.equal(pair('1-layer'), CL + '|' + CL + '>Active Layer', '1-layer → Clothing>Active Layer');
    assert.equal(pair('2-layer'), CL + '|' + CL + '>Static', '2-layer → Clothing>Static');
    assert.equal(pair('3-layer'), CL + '|' + CL + '>Shell', '3-layer → Clothing>Shell');
    assert.equal(pair('Layer 1'), CL + '|' + CL + '>Active Layer', 'word order is not a different layer');
    assert.equal(pair('2-layer 3-layer'), CL + '|' + CL + '>Shell', 'a combined label is worn as the outermost layer');
    assert.equal(pair('1-layer 2-layer'), CL + '|' + CL + '>Static', '…and the warmer of the two for an inner garment');

    // Garments the user named explicitly.
    assert.equal(pair('pants'), CL + '|' + CL + '>Bottoms', 'pants → Clothing>Bottoms');
    assert.equal(pair('leggins'), CL + '|' + CL + '>Bottoms', "the CSV's own misspelling still files as Bottoms");
    assert.equal(pair('gloves'), CL + '|' + CL + '>Gloves', 'gloves → Clothing>Gloves');
    assert.equal(pair('hat'), CL + '|' + CL + '>Head', 'a hat files as headwear');
    assert.equal(pair('beanie'), CL + '|' + CL + '>Head', 'a beanie is the same filing target as a hat');
    assert.equal(pair('Camouflage Balaclava Hat'), CL + '|' + CL + '>Head',
      'a balaclava is headwear (not the general accessory bucket)');
    assert.equal(pair('Merino Buff'), CL + '|' + CL + '>Neck', 'a buff files as neckwear');
    assert.equal(pair('neck gaiter'), CL + '|' + CL + '>Neck',
      'a neck gaiter is neckwear, never the footwear gaiters rule');
    // Notion-style LIST TITLES: "Accessory · Detail" names the clothing
    // accessory group, not nothing. It used to match no rule, so the row kept
    // no subcategory and the pack captioned the item "Accessory · Detail"
    // (user report: Red Sunglasses should import as Clothing > Accessories).
    // The general bucket is retired, so the group and its eyewear file as Head.
    assert.equal(pair('Accessory · Detail', 'Red Sunglasses'), CL + '|' + CL + '>Head',
      'an "Accessory" list files its rows under Clothing>Head');
    assert.equal(pair('Accessory'), CL + '|' + CL + '>Head', 'a bare "Accessory" category is the headwear group');
    assert.equal(pair('', 'Red Sunglasses'), CL + '|' + CL + '>Head',
      'a row with no category still reads sunglasses from its own name');
    assert.equal(pair('socks'), CL + '|' + CL + '>Socks', 'socks → Clothing>Socks');
    assert.equal(pair('shoes'), CL + '|' + CL + '>Shoes', 'shoes → Clothing>Shoes');
    assert.equal(pair('gaiters'), CL + '|' + CL + '>Shoes', 'gaiters are worn on the feet');
    // A canonical category cell names the GROUP, not the layer. "Clothing" plus
    // a windbreaker's product name used to come back with no sub at all, so the
    // garment never reached the Shell column (user report 2026-11-23).
    assert.equal(pair('Clothing', 'Dark Blue Kiprun Wind 900 UL Windbreaker running jacket foldable Decathlon'),
      CL + '|' + CL + '>Shell', 'a Clothing column plus a windbreaker name files the Shell layer');
    assert.equal(pair('Clothing', 'Merino Wool Socks'), CL + '|' + CL + '>Socks',
      'and the name answers any sub inside that same category');
    assert.equal(pair('Shelter', 'spare socks and a windbreaker'), 'Shelter ⛺|',
      "a description's words never refile the row's own group");

    // AN ACCESSORY THAT HOLDS A DEVICE IS NOT THE THING IT ATTACHES TO (user
    // report 2026-12-07: a "Backpack Camera Holder Clip" imported as
    // Backpack>Pack). It is a 70 g clip that carries a camera on a pack strap:
    // 'backpack' names where it goes and 'clip' used to mean a tent stake, so
    // both rules claimed it. It files where the name detector already puts it.
    const ELECT = 'Other 📦|Other 📦>Electronics';
    assert.equal(pair('', 'Backpack Camera Holder Clip'), ELECT,
      'a camera clip is not a backpack');
    assert.equal(pair('', 'Bike Mobile Holder Clip'), ELECT,
      'and a phone clip is not a tent stake');
    assert.equal(pair('backpack camera holder clip', 'Backpack Camera Holder Clip'), ELECT,
      'the same words in the category cell read the same way');
    assert.equal(pair('Backpack', 'Osprey Aether 60'), 'Backpack 🎒|Backpack 🎒>Pack',
      'a real pack still files as Pack');
    assert.equal(pair('', 'Tent stakes'), 'Shelter ⛺|Shelter ⛺>Stakes',
      'and a bare stake rule is untouched');

    // ── classifyItemName — a stored row's own NAME ──────────────────────
    // The name-only half of the same table, used to re-file a row that says
    // "nothing more specific" (Other, no sub). It must not invent a filing
    // for a name whose answer is itself Other.
    {
      const named = (name) => {
        const p = t.classifyItemName(name);
        return p ? (p.category + '|' + p.subcategory) : null;
      };
      assert.equal(named('Dark Blue Kiprun Wind 900 UL Windbreaker running jacket foldable Decathlon'),
        CL + '|' + CL + '>Shell', 'a windbreaker name files Clothing > Shell on its own');
      assert.equal(named('Merino Wool Socks'), CL + '|' + CL + '>Socks', 'and any other garment the table names');
      assert.equal(named('Kindle e-reader'), null, 'a name whose answer is Other declines — nothing to move it to');
      assert.equal(named('Silicone Waterproof Shoe Covers'), null, 'so does a shoe cover');
      assert.equal(named('Backpack Camera Holder Clip'), null,
        'and a camera clip — Other Electronics is not a filing it moves a row to');
      assert.equal(named('Something Totally Unknown'), null, 'and a name the table does not know');
      assert.equal(named(''), null, 'an empty name never answers');
    }
    // SLEEP CLOTHING IS SLEEP GEAR, NOT DAYWEAR (user report 2026-12-10:
    // "missing sleep bottoms"). A "Sleep Leggings" is what an overnight trip
    // wears INSIDE the bag, and the pack asks for it as Sleep's own `bottom`
    // role. Filing it as Clothing>Bottoms closed a loop: the recommendation was
    // added, filed as daywear, and the Sleep ask it was added for still read
    // "missing" — while the pair suppressed the day's actual Bottoms row.
    const SLEEP = 'Sleep 🛌';
    assert.equal(pair('', 'Thermal Sleep Leggings'), SLEEP + '|' + SLEEP + '>Bottoms',
      'sleep leggings file as Sleep > Bottoms, not as daywear');
    assert.equal(pair('', 'Sleep Shorts'), SLEEP + '|' + SLEEP + '>Bottoms', 'sleep shorts too');
    assert.equal(pair('', 'Thermal Sleep Top'), SLEEP + '|' + SLEEP + '>Top',
      'and the sleep top as Sleep > Top');
    assert.equal(pair('', 'Light Sleep Tee'), SLEEP + '|' + SLEEP + '>Top',
      'a sleep tee is no headlamp (it used to file as Essentials > Headlamp)');
    assert.equal(pair('', 'Sleep Mask / Earplugs'), SLEEP + '|' + SLEEP + '>Accessories',
      'the sleep mask is a Sleep accessory');
    assert.equal(pair('', 'Down Quilt'), SLEEP + '|' + SLEEP + '>Bag',
      'the bag rules still answer first for a quilt');
    assert.equal(pair('', 'Sleeping Bag Liner'), SLEEP + '|' + SLEEP + '>Bag',
      'a sleeping bag liner is a Bag, not a garment');
    assert.equal(pair('', 'Merino Leggings'), CL + '|' + CL + '>Bottoms',
      'daywear leggings without the word Sleep are untouched');

    // A PHONE'S ACCESSORIES ARE NOT THE PHONE (user report 2026-12-10): a case,
    // a charger or a bag must not answer the trip's Mobile requirement.
    assert.equal(pair('', 'Phone Case'), 'Other 📦|Other 📦>Electronics',
      'a phone case is not a phone — it files as an accessory');
    assert.equal(pair('', 'Phone Charger'), 'Other 📦|Other 📦>Electronics',
      'and a charger is not the phone it charges');
    assert.equal(pair('', 'Waterproof Phone Pouch'), 'Other 📦|Other 📦>Electronics',
      'nor a pouch');
    assert.equal(pair('', 'Mobile Phone'), 'Essentials 🧭|Essentials 🧭>Mobile',
      'a real phone still files as Mobile');

    const shoeCoverPair = pair('Silicone Waterproof Shoe Covers');
    assert.ok(shoeCoverPair && shoeCoverPair.indexOf('Other 📦|') === 0,
      'a shoe cover is not a shoe — it files under Other (got ' + shoeCoverPair + ')');
    assert.equal(pair('underware'), CL + '|' + CL + '>Bottoms', 'underwear is worn below the waist');
    assert.equal(pair('UL underwear'), CL + '|' + CL + '>Bottoms', 'the reported item files as Bottoms');
    assert.equal(pair('Merino boxers'), CL + '|' + CL + '>Bottoms', 'boxers are bottoms');
    assert.equal(pair('Sports bra'), CL + '|' + CL + '>Active Layer', 'a bra stays the worn top layer');

    // The two subcategories the taxonomy gained for imported rows. The
    // detector already knew them; the IMPORT TABLE did not, so a CSV row named
    // only "Toothbrush" fell past every rule, and "Kindle e-reader" was not
    // recognized as personal electronics (user request: import into the new
    // subcategories, not into First Aid / Other-with-no-sub).
    assert.equal(pair('', 'Toothbrush'), 'Other 📦|Other 📦>Hygiene',
      'a toothbrush files in Other>Hygiene, not First Aid');
    assert.equal(pair('Essentials', 'Dental floss'), 'Other 📦|Other 📦>Hygiene',
      'a stale Essentials heading still re-parents a care item by its NAME');
    assert.equal(pair('', 'Kindle e-reader'), 'Other 📦|Other 📦>Electronics',
      'an e-reader files in Other>Electronics');

    // Waterproof is a construction, not a category: the garment decides.
    assert.equal(pair('1-layer', 'Waterproof Jacket 10000mm'), CL + '|' + CL + '>Shell',
      'a waterproof jacket is a shell even when the category says 1-layer');
    assert.equal(pair('pants', 'Fully waterproof pants'), CL + '|' + CL + '>Bottoms',
      'waterproof trousers are bottoms, not a shell');
    assert.equal(pair('bag', 'Waterproof Storage Bag 20l'), null,
      'a waterproof bag is not outerwear — no garment shape, no guess');

    // Sleep, shelter and carry.
    assert.equal(pair('800f sleeping bag'), 'Sleep 🛌|Sleep 🛌>Bag', 'a fill-power sleeping bag files as Sleep>Bag');
    assert.equal(pair('sleeping pad'), 'Sleep 🛌|Sleep 🛌>Pad', 'sleeping pad → Sleep>Pad');
    assert.equal(pair('1-person tent'), 'Shelter ⛺|Shelter ⛺>Tent', 'the tent rule survives a capacity prefix');
    assert.equal(pair('tarp'), 'Shelter ⛺|Shelter ⛺>Tarp', 'tarp → Shelter>Tarp');
    assert.equal(pair('footprint'), 'Shelter ⛺|Shelter ⛺>Groundsheet', 'a footprint is the groundsheet role');
    assert.equal(pair('tent stakes'), 'Shelter ⛺|Shelter ⛺>Stakes', 'stakes → Shelter>Stakes');
    assert.equal(pair('backpack'), 'Backpack 🎒|Backpack 🎒>Pack', 'a backpack is the Backpack category, sub Pack');
    assert.equal(pair('hip belt'), 'Backpack 🎒|Backpack 🎒>Other', 'a hip belt is a pack accessory, not a second pack');
    // Bags and belts worn on the move ride with the pack (user request).
    assert.equal(pair('waist bag'), 'Backpack 🎒|Backpack 🎒>Pack', 'a waist bag is carry gear — Backpack>Pack');
    assert.equal(pair('sport belt'), 'Backpack 🎒|Backpack 🎒>Pack', 'a sport belt files with the pack');
    assert.equal(pair('waist belt'), 'Backpack 🎒|Backpack 🎒>Pack', 'so does a waist belt');
    assert.equal(pair('Blue chest waist bag Osprey UL'), 'Backpack 🎒|Backpack 🎒>Pack',
      'a chest/waist bag named only in the item column still reaches Backpack>Pack');
    assert.equal(pair('', 'Invisible Travel Waist Belt'), 'Backpack 🎒|Backpack 🎒>Pack',
      'and so does a waist belt when the row has no category at all');
    assert.equal(pair('Backpack'), 'Backpack 🎒|Backpack 🎒>Pack',
      "the row's own 'Backpack' category keeps the Pack sub");

    // Cook, essentials, companion.
    assert.equal(pair('water filter'), 'Cook & Hydration 🍳|Cook & Hydration 🍳>Filter', 'water filter → Cook>Filter');
    assert.equal(pair('200ml pot'), 'Cook & Hydration 🍳|Cook & Hydration 🍳>Cookware', 'a pot is Cookware');
    assert.equal(pair('water bladder'), 'Cook & Hydration 🍳|Cook & Hydration 🍳>Bottle', 'a bladder files with boots');
    assert.equal(pair('light'), 'Essentials 🧭|Essentials 🧭>Headlamp', 'a lamp lights the same column as a headlamp');
    assert.equal(pair('tools'), 'Essentials 🧭|Essentials 🧭>Repair', 'tools → Essentials>Repair');
    assert.equal(pair('bowl', 'Dog - Bowl'), 'Companion 🐕|Companion 🐕>Dog Gear',
      "a pet's bowl is filed by the animal, not as Cookware");

    // Personal electronics DO name a filing target now (user request
    // 2026-11-22: "maybe this one can be imported as others → electronics").
    // It is Other>Electronics — NOT the Essentials>Headlamp power column: a
    // Bluetooth headband is not the lamp a trip depends on. The row keeps its
    // own word instead of falling to a mapped group heading.
    assert.equal(pair('electronics'), 'Other 📦|Other 📦>Electronics',
      'electronics files under Other>Electronics');
    assert.equal(pair('White Bluetooh Earphones'), 'Other 📦|Other 📦>Electronics',
      'a named pair of Bluetooth earphones does too');
    assert.ok(t.subs('Other').indexOf('Electronics') !== -1,
      'Other declares the Electronics sub (got ' + JSON.stringify(t.subs('Other')) + ')');
    // Dental/wash kit is its own Essentials section, not First Aid (user request
    // 2026-11-22: "an essentials → toothbrush care section").
    assert.ok(t.subs('Other').indexOf('Hygiene') !== -1,
      'Other declares the Hygiene sub (got ' + JSON.stringify(t.subs('Other')) + ')');

    // The ACTIVITY vocabulary is CLOSED. A stored camping/climbing tag is a word
    // a file carried, not an activity the app offers, so the normalizer drops it
    // (the heal and the server migration both rewrite with this function).
    assert.equal(t.normalizeActivityValue('hiking;camping'), 'hiking',
      'a non-canonical activity is dropped from a stored value');
    assert.equal(t.normalizeActivityValue('climbing'), '',
      '…and a value left with nothing canonical becomes empty');
    assert.equal(t.normalizeActivityValue('trekking;run'), 'hiking;running',
      'known words map onto the canonical ids');
    assert.deepEqual(t.normalizeActivityValue(['walk', 'camping']), ['walk'],
      'the shape is preserved — an array stays an array');
    assert.equal(t.normalizeActivityValue('any;camping'), 'any',
      'the any wildcard survives the pass');

    // A vocabulary value this table does not own is still a MISS, not a guess:
    // the caller's detector and then 'Other' answer for it.
    assert.equal(pair('zip bag'), null, "a generic bag is not a pack — it must not be guessed into Backpack");
    assert.equal(pair('seating'), null, 'seating is not a sleep pad');

    // Already-canonical labels carry through, and the row keeps its own sub.
    assert.equal(pair('Clothing'), CL + '|', "a canonical 'Clothing' keeps the category");
    assert.equal(pair('Cook & Hydration'), 'Cook & Hydration 🍳|', 'a canonical renamed label resolves to the new key');

    // No category column: the item name is the only signal, used with the same
    // ordered table (never the description alone).
    assert.equal(pair('', 'Merino Socks'), CL + '|' + CL + '>Socks', 'a nameless category still classifies a named pair of socks');
    assert.equal(pair('', ''), null, 'nothing to classify → null');

  // ── A device's mount is not the pack ───────────────────────────────────
  // User report 2026-12-10: a "Backpack Camera Holder Clip" filed Other >
  // Electronics was listed as the trip's PACK in the gear checklist. The pack
  // read the stale `isBackpack` flag the edit dialog derives FROM THE NAME —
  // 'backpack' in that name says where the clip hangs, not what it is — and
  // resolveCategory answered Backpack for it. ONE predicate now says what
  // those names are, and the flag cannot outvote it.
  {
    assert.equal(t.isDeviceAccessoryName('Backpack Camera Holder Clip'), true,
      'a camera holder clip is a device mount');
    assert.equal(t.isDeviceAccessoryName('Bike Mobile Holder Clip'), true,
      'so is a phone clip');
    assert.equal(t.isDeviceAccessoryName('Water Bottle Pouch'), true,
      'and a bottle pouch');
    assert.equal(t.isDeviceAccessoryName('Osprey Exos 58 Backpack'), false,
      'a pack is not — no device word');
    assert.equal(t.isDeviceAccessoryName('Camera'), false,
      'a bare device is not a mount');
    assert.equal(t.isDeviceAccessoryName(''), false, 'and nothing is nothing');

    assert.equal(t.resolveCategory({
      name: 'Backpack Camera Holder Clip', category: 'Other 📦',
      subcategory: 'Other 📦>Electronics', isBackpack: true,
    }), 'Other', 'the stale flag no longer answers Backpack for a device mount');
    assert.equal(t.resolveCategory({
      name: 'Osprey Backpack with bottle holder', category: 'Backpack 🎒',
      subcategory: 'Backpack 🎒>Pack', isBackpack: true,
    }), 'Backpack', 'a row FILED as the pack keeps it, even naming a bottle holder');
    assert.equal(t.resolveCategory({ name: 'Osprey Exos 58', category: 'Backpack 🎒', isBackpack: true }),
      'Backpack', 'and a plain pack is untouched');
  }

  // ── A stated category + subcategory is the only source of truth ────────
  // User rule 2026-12-10: "the assigned category and subcategory is the only 1
  // source of truth! don't guess subcategories after an item is imported and
  // assigned a category and subcategory." The item below is filed Sleep ›
  // Accessories and its name merely mentions the tarp it can double as; the
  // Sleep→Shelter name rule used to answer Shelter › Tarp for it in every badge
  // and every matrix column.
  {
    assert.equal(t.resolveCategory({
      name: 'Survival Emergency  Silver Mat/tarp', category: 'Sleep 🛌',
      subcategory: 'Sleep 🛌>Accessories',
    }), 'Sleep', 'a stated Sleep sub outranks the word "tarp" in the name');
    assert.equal(t.resolveCategory({
      name: 'Camping Pillow', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Accessories',
    }), 'Sleep', 'and every other stated Sleep sub does the same');

    // The legacy heal still fires where the FILING is the old one: a tent saved
    // under Sleep's own old sub names.
    assert.equal(t.resolveCategory({
      name: 'MSR Hubba Hubba', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Tent',
    }), 'Shelter', 'a stored Sleep › Tent row is still healed into Shelter');
    assert.equal(t.resolveCategory({
      name: 'Big Agnes Copper Spur Tent', category: 'Sleep 🛌', subcategory: 'Sleep 🛌>Other',
    }), 'Shelter', 'and a row whose Sleep filing says nothing keeps the name fallback');
    assert.equal(t.resolveCategory({
      name: 'DD 3x3 Tarp', category: 'Shelter ⛺', subcategory: 'Shelter ⛺>Tarp',
    }), 'Shelter', 'a shelter item is untouched');
  }
  }
}

run();
console.log('GearTaxonomy.tests.js: all assertions passed');
