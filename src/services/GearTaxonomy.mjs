/**
 * src/services/GearTaxonomy.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Canonical gear category + subcategory taxonomy.
 *
 * Single source of truth for the gear category enum used by every surface:
 * the Gear Pack widget (pack DOM), the Gear Category widget, the Gear Closet
 * panel, the gear edit dialog (GearEditDialog mainCats), and the gear
 * auto-detection service. Before this module each consumer hand-maintained its
 * own copy, and they drifted:
 *
 *   • the edit dialog / detection service stored tents as 'Sleep 🛌' with
 *     subcategory 'Tent', while the pack + category widgets had invented a
 *     top-level 'Shelter' group (fed only by the recommended-catalog's
 *     'shelter' category) — so the same tent could render under 'Sleep' or
 *     'Shelter' depending on how it was created;
 *   • 'Nutrition' (dialog) vs 'Cook' vs 'Cook & Hydration' (widgets) named the
 *     same category three ways, and items carrying two of them produced two
 *     groups both titled "Cook & Hydration";
 *   • the Essentials icon drifted between 🧭 (dialog/detection/closet) and 🧰
 *     (widgets).
 *
 * The canonical set is:
 *   Clothing, Companion, Sleep, Shelter, Cook & Hydration, Essentials, Other
 * (Shelter is split out of Sleep, and Nutrition is renamed Cook & Hydration).
 * `normalizeCategory` maps every legacy/emoji-suffixed label onto that set;
 * `resolveCategory` additionally reclassifies a legacy 'Sleep' item whose
 * subcategory (or name) is a shelter element (Tent/Tarp/Bivy/Groundsheet/etc.)
 * into 'Shelter', so pre-existing saved 'Sleep 🛌 > Tent' rows keep rendering
 * correctly after the migration. It also generalises that rule: a stored
 * subcategory that names a canonical sub of exactly one OTHER category, and
 * none of its own category's subs, resolves to that category — so a sunscreen
 * saved as `Clothing 🧥 > Sun Protection` files under Essentials instead of
 * rendering as an orphan in the flat tail below the Clothing group.
 *
 * Usage:
 *   import { GearTaxonomy } from '/js/services/GearTaxonomy.mjs';
 *   GearTaxonomy.normalizeCategory('Nutrition 🍳') // → 'Cook & Hydration'
 *   GearTaxonomy.resolveCategory(item)             // subcategory-aware
 *   GearTaxonomy.label('Cook & Hydration')         // → 'Cook & Hydration'
 *   GearTaxonomy.icon('Essentials')                // → '🧭'
 *   GearTaxonomy.color('Shelter')                  // → '#60a5fa'
 *
 * Bridge: attaches to `window.GearTaxonomy` when a window exists. This is the
 * SECOND sanctioned service window-bridge alongside `window.ConnectionMonitor`
 * (AGENTS.md §8): classic include-pipeline consumers (GearClosetPanel,
 * GearEditDialog) cannot `import`, so they read the taxonomy through the
 * bridge at call time (mount/open, which happens after the deferred module
 * block has run). ESM consumers (the widgets, gear-detection) may import the
 * named export — it resolves to the same module instance via the shared
 * `/js/services/GearTaxonomy.mjs` URL.
 */

// ═══ Backpack — a CATEGORY, not an Essentials subcategory ════════════════
// docs/backpack-gear-feature.md §3.1a made an owned backpack a first-class,
// capacity-aware item. It was stored as `Essentials 🧭>Pack`, and every surface
// then routed it back out into its own Backpack group — so the stored value and
// the displayed category said two different things (the user's report: a
// "Backpack" row still arriving under Essentials). It is a category now, with
// ONE owner for its four facts: the pack's groups/tabs, the optimizer's rail
// and the edit dialog all read these instead of keeping private copies.
//
// It LEADS `ORDER` (user request: the pack is the primary carry, so its group,
// tab and rail entry come before every other category — the same precedence the
// gear closet's chip row and the pack's own `_catOrder` already give it).
//
// It is IN the planned set, and that is a correction rather than a feature: the
// engine publishes a carry recommendation for every trip (`SUGGEST.Backpack` —
// a daypack at a day shape, a pack at an overnight one) on layer `carry`, and a
// category the engine plans but no surface renders is a recommendation with no
// renderable home — the optimizer's columns come from `subs`, so `carry` had no
// column and the pack was invisible in the simulator in EVERY mode and shape
// (measured: 0 pack chips across mode × shape, while `suggestFor` answered with
// the row). Keeping it out of `ORDER` is what made that possible; the old
// rationale ("the engine does not plan which bag you carry", §12a) is exactly
// the thing that has to be false for the recommendation to exist at all.
// `storageId` is the value a gear item STORES ('Backpack 🎒', the emoji-suffixed
// form every category uses).
const BACKPACK = Object.freeze({
  key: 'Backpack',
  label: 'Backpack',
  icon: '🎒',
  color: '#2dd4bf',
  storageId: 'Backpack 🎒',
});

// A–Z, and that is the whole rule (user request 2026-11-25: "make the
// categories and subcategories sorted A-Z in the canonical place … and in
// other places where we display the categories and subcategories"). Every
// surface that renders a category row or group reads this list for its order,
// so sorting here sorts the closet chips, the pack sections, the checklist,
// the optimizer rail and the coverage matrix together. Backpack still leads by
// alphabet, so the pack-first precedence the earlier hand order gave it is
// preserved without a special case.
const ORDER = Object.freeze([
  'Backpack', 'Clothing', 'Companion', 'Cook & Hydration', 'Essentials', 'Other', 'Shelter', 'Sleep',
]);

// Canonical category → { label, icon, color, subs }. `subs` is the display
// taxonomy the gear edit dialog uses; it is intentionally a plain array (the
// dialog maps id → label itself for its localized pill rows).
//
// `subs` is ALSO the optimizer's column list (GearOptimizerPanel builds
// `CATS[key].cols` from it), which is why a category's subcategories are not
// decoration: a layer with no subcategory here has no column to render into.
const CATEGORIES = Object.freeze({
  // The pack's four facts are read from the `BACKPACK` descriptor above rather
  // than restated, so the category entry and the closet/rail/dialog owner can
  // never disagree about the key, icon or colour. `Pack` is the subcategory a
  // stored backpack already carries (`Essentials 🧭>Pack` before the split,
  // `Backpack 🎒>Pack` after), so owned packs classify into the `carry` column
  // with no second migration.
  // 'Pack Liner' and 'Waterproof Cover' are SUBcategories of the pack, not
  // second packs (user request: "category Backpack. we need to add
  // subcategories: pack, packliner, waterproof cover, others"). Each one names
  // its own job — the bag, the bag's waterproofing and the cover that backs it
  // up — so the pack's group, the optimizer's columns and the closet's chips
  // can file an owned liner or cover without pretending it is a pack. 'Other'
  // is the honest home for a pack accessory none of the three names ('Pack')
  // stays the DEFAULT answer for an unfiled pack row.
  'Backpack': {
    label: BACKPACK.label, icon: BACKPACK.icon, color: BACKPACK.color,
    subs: Object.freeze(['Pack', 'Pack Liner', 'Waterproof Cover', 'Other']),
  },
  'Clothing': {
    label: 'Clothing', icon: '🧥', color: '#38bdf8',
    // Clothing subcategory ORDER is A–Z (user request 2026-11-25), like every
    // other list here and like every category list. It used to be the
    // body-part progression (head → hands → torso → legs → feet), which reads
    // well on a body but made the same list impossible to scan in the closet
    // chips, the pack's empty-sub row and the optimizer columns: the reader
    // had to remember the anatomy to find "Socks". This is the SINGLE source
    // of truth — GearOptimizerPanel, GearEditDialog, GearPackWidget and
    // GearClosetPanel all render their Clothing subs from it.
    //
    // 'Head' and 'Neck' are the two filing targets the item's own name can
    // answer (a beanie is headwear, a buff is neckwear), and they are the WHOLE
    // split: both answer the engine's `acc` role. There is no general
    // 'Accessories' sub — the engine never recommends a "general" accessory
    // (every catalog `acc` row is headwear, neckwear or eyewear), so a third
    // target was a column no requirement and no recommendation could ever fill
    // (user report 2026-11-30: "we don't seem to recommend anything in the
    // clothing->accessories subcategory"). Eyewear is HEAD here: it is worn on
    // the head, which is also how the module already filed a sun cap and how the
    // starter closet seeds its accessory rows. Rows saved as
    // `Clothing 🧥>Accessories` are MIGRATED, not stranded — `normalizeSubcategory`
    // reads them as Head and the one-pass heal rewrites them (a buff is
    // retargeted to Neck by the name split before that).
    // 'Others' is the honest bucket for a Clothing row none of the body-part
    // names answer — the shipped case is underwear, filed by the user rather
    // than forced into Bottoms (which names a leg layer, not a base garment).
    // It is a FILING target, not a new requirement: the engine still classifies
    // the row's ROLE from its name (`layerFor` reads "underwear" as `bottom`),
    // so the optimizer keeps advising the layer it belongs to.
    subs: Object.freeze(['Active Layer', 'Bottoms', 'Gloves', 'Head', 'Neck', 'Others', 'Shell', 'Shoes', 'Socks', 'Static']),
  },
  'Companion': {
    label: 'Companion', icon: '🐕', color: '#52d399',
    // A DOG'S KIT IS NOT ONE BUCKET (user request 2026-12-13: "add more
    // subcategories for the companion category"). Two filings held the whole
    // companion's gear, so a dog's food, water, first-aid kit and coat all sat
    // under 'Dog Gear' and no list could show what the dog carries. Each filing
    // is its own answer a trip can pack, and every one is a FILING target only
    // — the engine still classifies the role from the name.
    subs: Object.freeze([
      'Dog Clothing', 'Dog First Aid', 'Dog Food', 'Dog Gear', 'Dog Hydration', 'Dog Sleep',
    ]),
  },
  'Sleep': {
    label: 'Sleep', icon: '🛌', color: '#a78bfa',
    // THE ONE CATEGORY WHOSE ORDER IS PHYSICAL, NOT ALPHABETICAL (user report
    // 2026-12-11: "make sure the subcategories are shown in the right order
    // (canonical order)"). A–Z put Accessories first and the pad fourth, so the
    // pack drew the eye mask before the thing you lie on and the sleeping bag
    // before the top you wear in it. The canonical order is the ENGINE's sleep
    // ladder — `GearKit`'s sleep layer map (pad, bag, top, bottom, acc) — which
    // is the order the kit is built and packed in: what you lie on, what you
    // sleep in, what you sleep in it, then the extras. Every other category
    // below stays A–Z on purpose (Clothing's A–Z was an explicit request).
    subs: Object.freeze(['Pad', 'Bag', 'Top', 'Bottoms', 'Accessories']),
  },
  'Shelter': {
    label: 'Shelter', icon: '⛺', color: '#60a5fa',
    // NO 'Footprint' sub (user request). A footprint and a groundsheet are the
    // same job — the requirement ladder has a single `ground` role for both and
    // the pack names exactly ONE ground row per pack — so two filing targets for
    // one job let a pack list a footprint AND a groundsheet for the same need.
    // Rows already saved as `Shelter ⛺>Footprint` are MIGRATED, not dropped:
    // `SUBCATEGORY_ALIASES` below reads and rewrites them as `Groundsheet`.
    // Name-based classification keeps the word (see `layerFor`'s `ground`
    // tokens), so an item merely NAMED "Tent Footprint" still files correctly.
    // 'Others' is the honest bucket for a shelter row the named subs do not
    // answer — a guyline kit, a repair sleeve, a shelter accessory — so the row
    // is filed rather than forced into Tent or Stakes, which name a body of the
    // shelter (user request 2026-12-14: "add an additional shelter->others").
    // It is a FILING target, not a new requirement: the engine still reads the
    // row's ROLE from its name (`layerFor`), so the optimizer keeps advising
    // the layer it belongs to.
    subs: Object.freeze(['Bivy', 'Groundsheet', 'Others', 'Stakes', 'Tarp', 'Tent']),
  },
  'Cook & Hydration': {
    label: 'Cook & Hydration', icon: '🍳', color: '#f472b6',
    // Winter Fuel is a role, not a second stove. Existing rows stored under
    // Stove remain valid; name-based GearKit/Gear Pack classification moves
    // recognized winter fuel into this new optional subcategory at read time.
    //
    // Hydration is a FILING sub, not a new layer role: it is where the
    // plan-derived AUTO rows live (the Gear Pack's Water Carry /
    // Electrolyte Tabs, computed by HydrationScenario), which used to carry
    // no subcategory at all and therefore rendered the fallback caption
    // "Accessory · Detail" inside this very category. It classifies into the
    // EXISTING `bottle` role in GearKit.layerFor and GearPackCore._layer, so
    // the optimizer's matrix column list is deliberately NOT extended — a
    // second column on an existing key would double-list every item filed
    // under it.
    //
    // NO 'Nutrition' sub (user request: "remove nutrition"). It named the same
    // job as 'Food' — the closet's Food column, `GearKit.layerFor`'s `food`
    // role and the pack's Food Rations row all answer for it — so two filing
    // targets for one role let a pack list the same need twice. Rows already
    // saved as `Cook & Hydration 🍳>Nutrition` are MIGRATED, not stranded: the
    // value is DATA (written onto every gear item), so this is a rename and not
    // a caption edit — `SUBCATEGORY_ALIASES` below reads it as 'Food' and the
    // same one-pass migrations that handle 'Camp Layer' rewrite it.
    subs: Object.freeze(['Bottle', 'Cookware', 'Filter', 'Food', 'Hydration', 'Stove', 'Winter Fuel']),
  },
  'Essentials': {
    label: 'Essentials', icon: '🧭', color: '#f59e0b',
    // FOUR MORE FILINGS (user request 2026-12-13: "also for essentials"). A
    // knife, a fire source, a rescue beacon and the trip papers had no home but
    // 'Repair' or 'First Aid', so the list could not show them apart. They are
    // filing targets: no role claims them, and the engine still reads each row's
    // job from its name.
    // NO 'Pack' sub: a backpack is its own CATEGORY (`BACKPACK` above), not an
    // Essentials subcategory (user request: "Backpack has its own category
    // called Backpack … remove the Essentials > Backpack subcategory"). Items
    // saved before that split carry `Essentials 🧭>Pack`; they are relocated to
    // the Backpack category on read (`resolveCategory`) and rewritten in one
    // pass by the same migrations that handle the renamed Static sub.
    // 'Mobile' is a SUB of its own rather than another navigation row: the phone
    // and the map are DIFFERENT answers a trip can pack, and the optimizer's
    // matrix projects one column per sub and the pack groups one section per
    // sub. Folding the phone into 'Navigation' would have made the two compete
    // for a single recommendation slot, so only one of them could ever be
    // advised — which is why this is a sub of its own and not a second
    // Navigation row.
    //
    // It is called 'Mobile' (user request: "add a mobile sub category") and it
    // is the ONE filing target for the engine's `phone` role: the closet's
    // Phone/Mobile column, `GearKit.LAYER_CLASSIFIER.Essentials.phone` and the
    // pack's `phone` role all answer under this name, so a second Essentials sub
    // for that same role would give the matrix two columns keyed `phone` and
    // list every phone twice. The rename from 'Phone' is a migration and not a
    // caption edit: the value is DATA on saved rows, so `SUBCATEGORY_ALIASES`
    // reads — and the one-pass heals rewrite — `Essentials 🧭>Phone` as 'Mobile'.
    // 'Hygiene' USED to live here and was MOVED to the Other category (user
    // request 2026-11-26). It is a personal-care filing, not a trip-critical
    // essentials role, so it belongs with the other catch-all gear. Rows
    // already saved as `Essentials 🧭>Hygiene` are not stranded: Hygiene is no
    // longer one of this category's own subs, so `resolveCategory`'s unique-owner
    // rule relocates them to Other on read, and the one-pass heal rewrites the
    // stored category.
    subs: Object.freeze([
      'Documents', 'Emergency', 'Fire', 'First Aid', 'Headlamp', 'Mobile',
      'Navigation', 'Poles', 'Repair', 'Sun Protection', 'Tools',
    ]),
  },
  'Other': {
    label: 'Other', icon: '📦', color: '#94a3b8',
    // 'Electronics' is the personal-electronics filing (Bluetooth headband,
    // earbuds, speaker, e-reader). It is NOT the Essentials > Headlamp sub:
    // that one is the lamp/battery/cable a trip depends on, while a headband
    // with a speaker is simply the thing the user owns (user request
    // 2026-11-22: "maybe this one can be imported as others → electronics").
    //
    // 'Hygiene' is the dental/wash kit (toothbrush, paste, floss, soap, bidet).
    // It moved here from Essentials (user request 2026-11-26: "move the
    // essentails->hygiene subcategory to Others->hygiene"): it is personal
    // care, not a trip-critical essentials role, and Other is the category for
    // exactly that.
    // 'Any' is the third filing target (user request 2026-12-13: "add a new
    // subcategory for others — others › any … it should be canonical"). It is
    // for a row no named sub answers — a catch-all is honest where guessing a
    // sub is not — and it lives in the taxonomy so every surface that draws
    // Other's subs (closet chips, editor picker, pack groups, optimizer
    // columns) states the same three without a private copy.
    // …and two more catch-alls beside them (user request 2026-12-13: "also for
    // … others"): 'Comfort' for a camp chair, a pillow or a book, and 'Waste' for
    // the trash bag and the used-fuel canister — things a trip packs and counts
    // but no named filing answers.
    subs: Object.freeze(['Any', 'Comfort', 'Electronics', 'Hygiene', 'Waste']),
  },
});

// ── Canonical chrome icon NAMES ──────────────────────────────────────────
// The emoji above is DATA: it is baked into `storageId` ('Clothing 🧥') and
// therefore into every saved gear row. It must never change shape. The UI,
// however, draws category marks in icon positions, where a font cannot promise
// the glyph — so these name the shared stroke icons (`window.UL_ICONS`) and
// `iconSvg`/`subIconSvg` resolve them at render time. Keeping the two apart is
// what lets the storage vocabulary stay stable while the chrome becomes SVG.
const CATEGORY_ICON_NAMES = Object.freeze({
  'Backpack': 'svgBox',
  'Clothing': 'svgShirt',
  'Companion': 'svgPaw',
  'Sleep': 'svgMoon',
  'Shelter': 'svgCamp',
  'Cook & Hydration': 'svgFlame',
  'Essentials': 'svgCompass',
  'Other': 'svgBox',
});

// Keyed by the canonical subcategory label, because a sub belongs to exactly
// one filing role even when two parents share the word ('Bottoms' is Clothing
// and Sleep, and both read as the same silhouette).
const SUBCATEGORY_ICON_NAMES = Object.freeze({
  'Pack': 'svgBox',
  'Pack Liner': 'svgLayers',
  'Waterproof Cover': 'svgCloudRain',
  'Head': 'svgBeanie',
  'Neck': 'svgScarf',
  // Each Clothing role draws its own silhouette (user request 2026-11-25):
  // a tag for accessories, a triangle for layers, a footprint for feet and a
  // tent for Static left eleven pills wearing four glyphs.
  'Accessories': 'svgCarabiner',
  'Gloves': 'svgMitten',
  'Active Layer': 'svgBaseLayer',
  'Static': 'svgPuffer',
  'Shell': 'svgShell',
  'Bottoms': 'svgPants',
  'Socks': 'svgSock',
  'Shoes': 'svgBoot',
  'Dog Gear': 'svgPaw',
  'Dog Sleep': 'svgMoon',
  'Pad': 'svgMoon',
  'Bag': 'svgMoon',
  'Top': 'svgShirt',
  'Tent': 'svgCamp',
  'Tarp': 'svgCamp',
  'Bivy': 'svgCamp',
  'Groundsheet': 'svgLayers',
  'Stakes': 'svgPin',
  'Stove': 'svgFlame',
  'Winter Fuel': 'svgFlame',
  'Cookware': 'svgCoffee',
  'Filter': 'svgCloudRain',
  'Bottle': 'svgCloudRain',
  'Hydration': 'svgCloudRain',
  'Food': 'svgMeal',
  'Navigation': 'svgCompass',
  'Mobile': 'svgSignal',
  'First Aid': 'svgBandage',
  'Headlamp': 'svgSparkle',
  'Poles': 'svgRoute',
  'Repair': 'svgSettings',
  'Sun Protection': 'svgCloudSun',
  'Others': 'svgTag',
});

function _svgIcon(name) {
  try {
    return (typeof window !== 'undefined' && window.UL_ICONS && window.UL_ICONS[name]) || '';
  } catch (_) { return ''; }
}

/** The shared stroke icon's NAME for a category (never the emoji). */
function iconName(key) {
  const k = normalizeCategory(key);
  return CATEGORY_ICON_NAMES[k] || CATEGORY_ICON_NAMES['Other'];
}

/** The category's inline SVG when the shell registry has loaded, else ''. The
 *  caller keeps its emoji fallback for early boot and test sandboxes. */
function iconSvg(key) {
  return _svgIcon(iconName(key));
}

/** The shared stroke icon's NAME for a subcategory of `parentKey`. */
function subIconName(parentKey, subLabel) {
  const parent = normalizeCategory(parentKey);
  const sub = String(subLabel == null ? '' : subLabel).trim();
  return SUBCATEGORY_ICON_NAMES[sub] || CATEGORY_ICON_NAMES[parent] || CATEGORY_ICON_NAMES['Other'];
}

/** The subcategory's inline SVG when the shell registry has loaded, else ''. */
function subIconSvg(parentKey, subLabel) {
  return _svgIcon(subIconName(parentKey, subLabel));
}

// The legacy subcategory token that means "this is the backpack" — the sub half
// of a stored `Essentials 🧭>Pack` (and the modern `Backpack 🎒>Pack`).
const BACKPACK_SUB_TOKENS = Object.freeze(['pack', 'backpack']);

/** Does a stored subcategory say "backpack"? Anchored to the END of the token,
 *  exactly like the pack's `_isBackpackItem` regex, so a 'Dog Pack' (Companion
 *  gear) and a 'Pack Liner' (an Essentials item in its own right) are not
 *  stolen into the Backpack category. */
function isBackpackSubcategory(sub) {
  return _tokenSegments(sub).some((seg) => BACKPACK_SUB_TOKENS.indexOf(seg.toLowerCase()) !== -1);
}

// ═══ Legacy subcategory VALUES — one owner for the rename ═════════════════
// 'Camp Layer' was this subcategory's stored value (user request: "this should
// be renamed to 'Static' layer. we need to rename it anywhere else we still
// show Camp Layer"), and 'Footprint' was a Shelter subcategory the taxonomy
// no longer publishes (user request: "remove this subcategory"; a footprint and
// a groundsheet are one `ground` role, so it retires into 'Groundsheet'). Both
// are DATA — written onto every gear item (`subcategory: 'Clothing 🧥>Camp
// Layer'` / `'Shelter ⛺>Footprint'`) and living in the closet array, so a
// rename/retirement is a migration, never just a caption edit (AGENTS.md
// §2/§4.3: never silently rename a user data key).
//
// This map is the ONE place the old value is understood:
//   • display/normalize seams read it through `normalizeSubcategory`, so an
//     item that has not been migrated yet still READS as 'Static'/'Groundsheet';
//   • the one-pass store migration (src/stores/appDataStore.mjs
//     `healGearSubcategories`, plus scripts/migrate-gear-vocabulary.mjs
//     for the server rows) uses the same map to REWRITE it;
//   • nothing may re-introduce the old token as a written value.
// Keys are lowercased subcategory names; values are the canonical subcategory.
const SUBCATEGORY_ALIASES = Object.freeze({
  'camp layer': 'Static',
  'camp': 'Static',
  // 'Footprint' retires INTO 'Groundsheet' rather than being dropped: the item
  // still exists and still needs somewhere to file, and the surviving sub is
  // the same job. Dropping the value instead would strand every already-saved
  // footprint item on a subcategory no surface renders.
  'footprint': 'Groundsheet',
  // 'Nutrition' retires INTO 'Food' for the same two reasons: the item still
  // exists and still needs a subcategory the surfaces render, and 'Food' is
  // that same job (the closet's Food column, `layerFor`'s `food` role, the
  // pack's Food Rations row). Dropping it instead would strand every item saved
  // while the dialog published the pill on a subcategory no surface lists.
  'nutrition': 'Food',
  // 'Phone' is not a retirement but a RENAME: the Essentials sub for the
  // engine's `phone` role is now called 'Mobile' (user request: "add a mobile
  // sub category"), and the role, its column and its classifier are unchanged.
  // An item saved while the sub was published as 'Phone' therefore still opens
  // on a pill the dialog draws, and the one-pass heals rewrite it in place.
  'phone': 'Mobile',
  // SPELLINGS, not retirements. A stored subcategory is DATA — it arrives from
  // an imported CSV, an older build or a person typing — and "Bottom" /
  // "Sleeping Pad" named the same two shelves in the singular. They stay as
  // written and no surface lists them, so the Bottoms and Pad rows looked
  // missing while the closet held the items (user report 2026-12-09). Both
  // canonical values are the same inside either parent that owns them
  // (Clothing and Sleep each publish 'Bottoms'), so one bare alias is enough.
  'bottom': 'Bottoms',
  'sleeping pad': 'Pad',
  'sleep pad': 'Pad',
  'air pad': 'Pad',
  'sleeping mat': 'Pad',
});

// A subcategory RETIRED FROM ONE CATEGORY, keyed by its canonical parent. It
// cannot live in SUBCATEGORY_ALIASES above: 'Accessories' is still a Sleep sub
// (the eye mask, the pillow), so a bare-token alias would refile every sleep
// accessory into a Clothing sub. Scoping on the parent keeps the retirement to
// the category that dropped it — and the parent is what the stored pair already
// carries, so the read seam and the one-pass heal agree without a name lookup.
const CATEGORY_SUBCATEGORY_ALIASES = Object.freeze({
  // Clothing's general accessory bucket was retired once eyewear moved to Head
  // (2026-11-30): the engine's `acc` role only ever recommends headwear,
  // neckwear and eyewear, so the bucket was a column nothing could fill. An
  // already-saved row reads (and is rewritten) as Head; a buff is retargeted to
  // Neck by `accessorySubForName` BEFORE this runs — see
  // `appDataStore.healGearSubcategories`.
  clothing: Object.freeze({ accessories: 'Head' }),
});

/** The category a stored parent segment names, compared on its letters only
 *  (the segment carries the emoji suffix: 'Cook & Hydration 🍳>'). */
function _categoryByBareKey(bareKey) {
  if (!bareKey) return '';
  for (const key of Object.keys(CATEGORIES)) {
    if (key.replace(/[^A-Za-z]/g, '').toLowerCase() === bareKey) return key;
  }
  return '';
}

/** The category's OWN spelling of `token`, case- and space-insensitive, or ''.
 *  A stored name is DATA: a CSV column, an older build or a person typing
 *  "sleeping pad" produced a value the shelf does not publish, so the item
 *  filed into a group no surface lists and the canonical shelf read as empty. */
function _canonicalOwnedSub(catKey, token) {
  const want = String(token == null ? '' : token).trim().toLowerCase();
  if (!want || !catKey) return '';
  const cat = CATEGORIES[catKey];
  const subs = (cat && cat.subs) || [];
  for (const s of subs) if (String(s).toLowerCase() === want) return s;
  return '';
}

/** Canonical subcategory for a stored sub name (single token, bare or
 *  'Parent>Sub'). Unknown names pass through unchanged — a value this taxonomy
 *  does not own must never be rewritten. */
function normalizeSubcategory(sub) {
  const raw = String(sub == null ? '' : sub).trim();
  if (!raw) return '';
  const gt = raw.lastIndexOf('>');
  const parent = gt >= 0 ? raw.slice(0, gt + 1) : '';
  const last = (gt >= 0 ? raw.slice(gt + 1) : raw).trim();
  const canon = SUBCATEGORY_ALIASES[last.toLowerCase()];
  if (canon) return parent + canon;
  // The parent's OWN canonical spelling ('bottoms' → 'Bottoms'), asked first
  // because a word two categories own must be decided by the parent it came
  // with. The parent segment carries the emoji suffix ('Clothing 🧥>'), so it is
  // compared on its letters only — the same id every read seam stores.
  const parentKey = parent.replace(/[^A-Za-z]/g, '').toLowerCase();
  const ownedHere = _canonicalOwnedSub(_categoryByBareKey(parentKey), last);
  if (ownedHere) return parent + ownedHere;
  // A BARE token has no parent to decide it, so it is only corrected when
  // exactly one category owns the name; an ambiguous one stays as written.
  if (!parent) {
    const owners = [];
    for (const key of Object.keys(CATEGORIES)) {
      const hit = _canonicalOwnedSub(key, last);
      if (hit) owners.push(hit);
    }
    if (owners.length === 1) return owners[0];
  }
  // Category-scoped retirement (only Clothing dropped 'Accessories').
  const scoped = CATEGORY_SUBCATEGORY_ALIASES[parentKey];
  const scopedCanon = scoped ? scoped[last.toLowerCase()] : '';
  return scopedCanon ? (parent + scopedCanon) : raw;
}

/** Normalize a whole stored subcategory field — a string ('A>B;C>D'), an
 *  array of tokens, or empty. Shape is preserved so a caller can hand the
 *  result straight back to storage (the migration does exactly that). */
function normalizeSubcategoryValue(value) {
  if (Array.isArray(value)) return value.map(normalizeSubcategory).filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    return value.split(';').map((s) => normalizeSubcategory(s)).filter(Boolean).join(';');
  }
  return value;
}

// ═══ The ACTIVITY vocabulary — a closed set, and its one normalizer ═══
// An item states which activities it is for (`bestForActivity`, ';'-joined).
// That vocabulary is CLOSED: the app plans, colours, chips and filters exactly
// these four (`GearKit.ACT_DISPLAY_ORDER`), so a fifth token is a word a file
// carried, not an activity. Engine-side vocabulary is wider on purpose
// (`GearKit` maps 'mountaineering' → climbing for its own axis), which is how
// imported rows grew Camping and Climbing chips (user report 2026-11-22: "it is
// showing made up activities … we have our canonical activities").
//
// The one-pass heal (`appDataStore.healGearActivities`) and the server migration
// (`scripts/migrate-gear-vocabulary.mjs`) both rewrite with THIS function, so
// the stored value cannot disagree with the chips that render it.
const CANONICAL_ACTIVITIES = Object.freeze(['walk', 'hiking', 'cycling', 'running']);
const ACTIVITY_ALIASES = Object.freeze({
  walk: 'walk', walking: 'walk',
  hike: 'hiking', hiking: 'hiking', trek: 'hiking', trekking: 'hiking',
  run: 'running', running: 'running', jog: 'running', jogging: 'running',
  bike: 'cycling', biking: 'cycling', cycle: 'cycling', cycling: 'cycling',
  // The wildcard is not an activity but it is a legal stored value ('any' means
  // "fits everything"), so the normalizer keeps it instead of dropping it.
  any: 'any'
});

/** Canonical activity id for a stored token, or '' when the vocabulary does not
 *  own it (the token is dropped, never rewritten into a made-up id). */
function normalizeActivityToken(token) {
  const raw = String(token == null ? '' : token).trim();
  if (!raw) return '';
  return ACTIVITY_ALIASES[raw.toLowerCase()] || '';
}

/** Normalize a whole stored activity field — a string ('walk;camping'), an
 *  array of tokens, or empty. Shape is preserved so a caller can hand the result
 *  straight back to storage (the heal does exactly that). */
function normalizeActivityValue(value) {
  if (Array.isArray(value)) return value.map(normalizeActivityToken).filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    return value.split(';').map(normalizeActivityToken).filter(Boolean).join(';');
  }
  return value;
}

// ═══ Import classification — a foreign CSV's vocabulary → canonical pair ═══
// PackWizard, LighterPack and personal sheets name a row by the thing it IS
// ('1-layer', 'pants', 'hat', 'stakes', 'electronics'), not by this app's
// (category, subcategory) pair. Deciding which canonical group that vocabulary
// means is taxonomy knowledge — the same reason `resolveCategory` lives here —
// so the import dialog asks this module through the bridge it already reads for
// every other taxonomy question, instead of keeping a second copy of the enum.
//
// The rules are ordered and first-match-wins. '2-layer 3-layer' resolves to the
// OUTERMOST layer (Shell), because a garment built as both is worn as a shell.
// A miss returns null ON PURPOSE: the caller still has a name detector, and only
// when that declines too does the row land under Other. A guess here would make
// "no match" indistinguishable from a match (user request: an item the importer
// cannot place is 'Other').
const IMPORT_CATEGORY_RULES = Object.freeze([
  // Personal electronics have no trip-critical role of their own, so they file
  // under Other — but 'electronics' is a word a file uses, and the row should
  // keep it instead of falling to the mapped group heading.
  { re: /\b(electronics?|headphones?|earphones?|earbuds?|airpods?|headsets?|speakers?|soundbar|e-?readers?|kindle|bluetooth|bluetooh)\b/, category: 'Other', sub: 'Electronics' },
  // SLEEP BEFORE THE GARMENTS (user report 2026-12-10: "missing sleep bottoms").
  // Everything an overnight trip wears or lies on inside the bag files under
  // Sleep, and these rules have to run BEFORE the Clothing rules below — a
  // "Thermal Sleep Leggings" is a garment by its words, so the Bottoms rule
  // claimed it and the pair was filed as DAYWEAR. That closed a self-defeating
  // loop: the pack recommended a sleep bottom, the reader added it, the closet
  // filed it under Clothing, and Sleep's own `bottom` requirement still read
  // "missing" — while the same pair quietly counted as the day's Bottoms and
  // suppressed THAT row instead. `sleep(?:ing)?` must be a WORD, so a merino
  // baselayer or an ordinary shorts row is untouched.
  { re: /\b(sleeping bags?|quilts?|sleep(?:ing)? liners?|sleep sacks?|bivy (?:bag|cover))\b/, category: 'Sleep', sub: 'Bag' },
  { re: /\b(sleeping pads?|sleep(?:ing)? mats?|air ?mats?|mattress|pads?)\b/, category: 'Sleep', sub: 'Pad' },
  { re: /(?=[\s\S]*\bsleep(?:ing)?\b)(?=[\s\S]*\b(?:bottoms?|leggings?|leggins?|tights?|pants?|shorts?)\b)/, category: 'Sleep', sub: 'Bottoms' },
  { re: /(?=[\s\S]*\bsleep(?:ing)?\b)(?=[\s\S]*\b(?:tops?|tees?|shirts?|t-?shirts?|hoodies?|long sleeves?)\b)/, category: 'Sleep', sub: 'Top' },
  { re: /(?=[\s\S]*\bsleep(?:ing)?\b)(?=[\s\S]*\b(?:masks?|eye masks?|earplugs?|ear plugs?|accessor(?:y|ies)|socks?|booties|pillows?)\b)/, category: 'Sleep', sub: 'Accessories' },
  { re: /\bpillows?\b/, category: 'Sleep', sub: 'Accessories' },
  // A PHONE'S ACCESSORIES ARE NOT THE PHONE (user report 2026-12-10). A "Bike
  // Mobile Holder Clip", a "Phone Case" or a "Phone Charger" names the phone it
  // is FOR, and the phone rule below filed all three as Essentials > Mobile — so
  // one 70 g holder answered the trip's Mobile requirement and the pack stopped
  // asking for the phone that goes in it. Filed where the camera-holder rule
  // above puts these: Other > Electronics, an accessory whose device is named.
  { re: /(?=[\s\S]*\b(?:phones?|smartphones?|mobiles?|iphones?|cell ?phones?|tel[e\u00e9]fonos?|celulares?|m[o\u00f3]vil(?:es)?)\b)(?=[\s\S]*\b(?:holders?|clips?|clamps?|mounts?|cradles?|cases?|covers?|sleeves?|pouch(?:es)?|stands?|tripods?|gimbals?|chargers?|cables?|cords?|docks?|brackets?|adapters?|straps?)\b)/,
    category: 'Other', sub: 'Electronics' },
  // Feet, legs, hands and head first: 'waterproof pants', 'gaiters' and 'arm
  // warmers' are garments, so a broader rule ahead of them would misfile them.
  { re: /\b(socks?|injinji)\b/, category: 'Clothing', sub: 'Socks' },
  // NECK and HEAD are read BEFORE the footwear rule below: a "neck gaiter" is
  // worn around the neck, not on the foot, and the bare 'gaiters' token in the
  // shoes rule used to claim it. Both file the same `acc` role the pack has
  // always required; the split only names which part of the body carries it.
  { re: /\b(neck gaiters?|neck warmers?|buffs?|bandanas?|scarves?|scarfs?|snoods?|neck tubes?)\b/, category: 'Clothing', sub: 'Neck' },
  { re: /\b(hats?|beanies?|bennies?|caps?|balaclavas?|headbands?|visors?|sombreros?|helmets?|toques?)\b/, category: 'Clothing', sub: 'Head' },
  // A SHOE COVER is not a shoe: it is a silicone/rain overshoe carried over the
  // pair you walk in, so importing one must not satisfy the Shoes role of the
  // pack (user report 2026-11-23: "Silicone Waterproof Shoe Covers should be
  // imported as others"). It is filed under Other with no sub — the only
  // category that owns "nothing more specific".
  { re: /\b(shoe covers?|overshoes?)\b/, category: 'Other', sub: '' },
  { re: /\b(shoes?|sandals?|boots?|footwear|flip[ -]?flops?|gaiters?|cleats?|crampons?|microspikes?)\b/, category: 'Clothing', sub: 'Shoes' },
  { re: /\b(pants?|trousers?|shorts?|leggings?|leggins?|tights?|underwear|underware|boxers?|briefs?)\b/, category: 'Clothing', sub: 'Bottoms' },
  { re: /\b(gloves?|mittens?|arm warmers?|overgloves?)\b/, category: 'Clothing', sub: 'Gloves' },
  // A category cell that says only "Accessory" names the Clothing accessory
  // group, not the item's shape — Notion exports write list titles like
  // "Accessory · Detail", which used to match nothing and leave the row with no
  // subcategory (user report: "Red Sunglasses" should import as Clothing >
  // Accessories). Anchored so a genuine compound is still read by the rules
  // below. With the general bucket retired (2026-11-30) the group lands in Head:
  // the cell names the group, and Head is the group's filing target now.
  { re: /^\s*accessor(?:y|ies)\b/, category: 'Clothing', sub: 'Head' },
  // Eyewear is headwear: it is worn on the head, beside the cap and the beanie
  // (`accessorySubForName` applies the same rule to the pack's sections). It is
  // NOT a "general accessory" — that bucket is gone, and filing sunglasses
  // there is what left the optimizer's Accessories column permanently empty
  // while the same pair of glasses sat in the Head column (user report
  // 2026-11-30).
  { re: /\b(sunglasses|glasses|shades|goggles|eyewear)\b/, category: 'Clothing', sub: 'Head' },
  // A bra is the layer worn against the skin — Active Layer. Underwear, briefs
  // and boxers sit BELOW the waist and belong to Bottoms (the rule above): they
  // used to match here, which filed "UL underwear" in the top-layer column
  // (user report 2026-11-23).
  { re: /\b(bras?)\b/, category: 'Clothing', sub: 'Active Layer' },
  { re: /\b(softshells?|hardshells?|windbreakers?|wind ?shells?|rain ?shells?|shells?)\b/, category: 'Clothing', sub: 'Shell' },
  // (Sleep's bag/pad/clothing rules live ABOVE, before the Clothing rules —
  // see the note there.)
  // AN ACCESSORY THAT HOLDS A DEVICE IS NOT THE THING IT ATTACHES TO (user
  // report 2026-12-07: "this is not a backpack, this is a 'other' category" for
  // a "Backpack Camera Holder Clip"). The row is a 70 g clip that carries a
  // camera on a pack strap: 'backpack' names where it goes, not what it is, and
  // the bare 'clip' in it used to mean a tent stake. It files where the name
  // detector already puts it, so the two import paths agree.
  { re: /^(?=[\s\S]*\b(?:cameras?|phones?|smartphones?|mobiles?|gps|radios?|tripods?|bottles?|flasks?|keys?|packs?|backpacks?|bags?)\b)(?=[\s\S]*\b(?:holders?|clips?|clamps?|mounts?|brackets?|adapters?|attachments?)\b)/,
    category: 'Other', sub: 'Electronics' },
  // Shelter. Stakes before tents: 'tent stakes' names the stakes, and the tent
  // rule would otherwise claim it on the strength of the first word.
  { re: /\b(stakes?|pegs?|guylines?|guy lines?|clips?)\b/, category: 'Shelter', sub: 'Stakes' },
  { re: /\b(tents?|bivy|bivvy|tarp ?tents?)\b/, category: 'Shelter', sub: 'Tent' },
  { re: /\b(tarps?|ponchos?)\b/, category: 'Shelter', sub: 'Tarp' },
  { re: /\b(footprints?|groundsheets?|ground sheets?)\b/, category: 'Shelter', sub: 'Groundsheet' },
  // Carry — the pack and its two accessories are separate filing targets.
  { re: /\bpack liners?\b/, category: 'Backpack', sub: 'Pack Liner' },
  { re: /\b(rain covers?|pack covers?|backpack covers?|waterproof covers?)\b/, category: 'Backpack', sub: 'Waterproof Cover' },
  // Backpack accessories (holders/pockets/pouches) are not the pack itself.
  { re: /\b(water bottle holders?|bottle holders?|bottle pockets?|shoulder pouch(?:es)?|hip pockets?|pack pockets?|accessory pouch(?:es)?)\b/, category: 'Backpack', sub: 'Other' },
  { re: /\b(backpacks?|rucksacks?|daypacks?|fastpacks?)\b/, category: 'Backpack', sub: 'Pack' },
  { re: /^\s*packs?\s*$/, category: 'Backpack', sub: 'Pack' },
  // Bags and belts worn on the body while moving carry the pack's load, so
  // they file WITH the pack (user request: "waist bag, sport belt, waist
  // belts as backpack->pack"). A hip belt stays a Pack accessory.
  { re: /\b(waist bags?|waist belts?|sport belts?|chest (?:bags?|packs?)|fanny packs?|hip packs?|lumbar (?:packs?|belts?))\b/, category: 'Backpack', sub: 'Pack' },
  { re: /\bhip belts?\b/, category: 'Backpack', sub: 'Other' },
  // Cook & Hydration
  { re: /\b(water filters?|filters?|purifiers?)\b/, category: 'Cook & Hydration', sub: 'Filter' },
  { re: /\b(water bottles?|bottles?|water bladders?|bladders?|water pouch(?:es)?|flasks?|canteens?|hydration)\b/, category: 'Cook & Hydration', sub: 'Bottle' },
  { re: /\b(pots?|pans?|cups?|mugs?|sporks?|spoons?|forks?|bowls?|cookware|teapots?|kettles?|containers?|cutlery)\b/, category: 'Cook & Hydration', sub: 'Cookware' },
  { re: /\b(stoves?|burners?|fuel|canisters?)\b/, category: 'Cook & Hydration', sub: 'Stove' },
  { re: /\b(foods?|meals?|snacks?|rations?)\b/, category: 'Cook & Hydration', sub: 'Food' },
  // Essentials
  { re: /\b(headlamps?|flash ?lights?|torches?|lights?|lamps?|head lights?)\b/, category: 'Essentials', sub: 'Headlamp' },
  // Dental/wash kit is NOT first aid. The detection service already files a
  // toothbrush under Other > Hygiene (moved there from Essentials, user request
  // 2026-11-26), and the import table names the object so a CSV row that named only the object
  // fell past every rule to Other. Placed BEFORE First Aid so the earlier rule
  // wins, exactly as the detector orders them.
  { re: /\b(toothbrush(?:es)?|tooth ?paste|tooth powder|dental|\bfloss\b|mouth ?wash|tongue scraper|soap|body wash|shampoo|deodorant|razor|hairbrush|\bwipes\b|sanitizer|hand gel|hygiene|toilet paper|trowels?|cathole|\btoilet\b|tick cards?|tick removers?|tick twisters?|wag bags?)\b/, category: 'Other', sub: 'Hygiene' },
  { re: /\b(first aid|med ?kit|medkit|survival|whistles?)\b/, category: 'Essentials', sub: 'First Aid' },
  { re: /\b(repair|tools?|multi ?tools?|multitools?|knives?|knife|shovels?|spades?|pumps?|screwdrivers?|wrenches?|pliers?)\b/, category: 'Essentials', sub: 'Repair' },
  { re: /\b(sun ?protect(?:ion)?|sunscreens?|sun cream|lip balm|balsam|spf)\b/, category: 'Essentials', sub: 'Sun Protection' },
  { re: /\b(navigation|compass|maps?|gps)\b/, category: 'Essentials', sub: 'Navigation' },
  { re: /\b(mobile|phones?|smartphones?)\b/, category: 'Essentials', sub: 'Mobile' },
]);

/** Lowercase a category cell for matching: emoji, underscores and repeated
 *  whitespace are separators, not part of the word. */
// The Clothing accessory role's TWO filing targets share the engine's one `acc`
// role, so the item's own NAME is what chooses between them: a beanie (and
// every pair of glasses) is headwear, a buff is neckwear. ONE owner: the import
// rules below, the pack's sectioning and the one-pass store heal all ask this
// function.
const ACCESSORY_NECK_RE = /\b(buffs?|neck gaiters?|neck warmers?|neck tubes?|bandanas?|scarves?|scarfs?|snoods?|bragas?(?:\s+de\s+cuello)?|cuellos?|pañuelos?)\b/i;
const ACCESSORY_HEAD_RE = /\b(hats?|beanies?|bennies?|caps?|balaclavas?|headbands?|visors?|toques?|sombreros?|gorros?|cubreorejas|pasamonta\u00f1as|helmets?|sunglass(?:es)?|goggles?|eyewear|shades?|gafas?(?:\s+de\s+sol)?)\b/i;
/** A DEVICE'S MOUNT IS NOT THE THING IT MOUNTS ON — the name names a device
 *  (camera, phone, GPS, bottle…) AND the accessory that carries it (holder,
 *  clip, mount…). "Backpack Camera Holder Clip" is a 70 g clip that hangs on a
 *  pack strap: 'backpack' says where it goes, not what it is.
 *
 *  ONE owner, because four surfaces ask it and each one that kept its own copy
 *  got it wrong: the import table files these rows Other > Electronics, the
 *  pack must not read one as the trip's PACK, and the closet's edit dialog must
 *  not derive `isBackpack` from the word (user report 2026-12-10: "this is an
 *  other → electronics. why it was added in gear checklist as a recommendation
 *  as a PACK subcategory").
 */
const DEVICE_WORD_RE = /\b(?:cameras?|gopro|cams?|phones?|smartphones?|mobiles?|gps|radios?|tripods?|bottles?|flasks?|keys?)\b/i;
const DEVICE_ACCESSORY_RE = /\b(?:holders?|clips?|clamps?|mounts?|cradles?|brackets?|adapters?|attachments?|pouch(?:es)?|pockets?)\b/i;
function isDeviceAccessoryName(name) {
  const s = String(name == null ? '' : name);
  if (!s) return false;
  return DEVICE_WORD_RE.test(s) && DEVICE_ACCESSORY_RE.test(s);
}

function accessorySubForName(name) {
  const s = String(name == null ? '' : name);
  if (!s) return '';
  if (ACCESSORY_NECK_RE.test(s)) return 'Neck';
  if (ACCESSORY_HEAD_RE.test(s)) return 'Head';
  return '';
}

/**
 * Replace the SUB half of a stored subcategory value, keeping the parent and
 * the value's shape (array stays an array, ';'-joined stays a string). This is
 * the WRITE side of the Head/Neck split: rows filed 'Clothing 🧥>Accessories'
 * before the split are retargeted to the sibling sub their name names, never
 * re-parented (`reparentSubcategoryValue` owns that separate move).
 */
function retargetSubcategoryValue(value, toSub) {
  const target = String(toSub == null ? '' : toSub).trim();
  if (!target) return value;
  const one = (s) => {
    const str = String(s == null ? '' : s);
    const gt = str.lastIndexOf('>');
    if (gt < 0) return str;
    const sub = str.slice(gt + 1).trim();
    return sub ? (str.slice(0, gt + 1) + target) : str;
  };
  if (Array.isArray(value)) return value.map(one).filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    return value.split(';').map(one).filter(Boolean).join(';');
  }
  return value;
}

function _importLabel(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/[\uFE0F\u200D]/g, ' ')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** A canonical pair in the STORED shape: emoji-suffixed category id and a
 *  'Parent>Sub' token, which is what every closet row already carries. */
function _importPair(categoryKey, sub) {
  const id = storageId(categoryKey);
  return { category: id, subcategory: sub ? (id + '>' + sub) : '' };
}

/** Which canonical Clothing layer a '1-layer' / 'layer 2' / '3-layer' cell
 *  names, or '' when the cell is not a layer notation. */
function _importLayer(raw) {
  const s = _importLabel(raw);
  if (!s) return '';
  // Test the outermost layer first so '2-layer 3-layer' resolves the same way
  // '3-layer' does; a garment built as both is worn as the shell.
  if (/\b3\s*[- ]?\s*layers?\b|\blayer\s*3\b|\bl3\b/.test(s)) return 'Shell';
  if (/\b2\s*[- ]?\s*layers?\b|\blayer\s*2\b|\bl2\b/.test(s)) return 'Static';
  if (/\b1\s*[- ]?\s*layers?\b|\blayer\s*1\b|\bl1\b|\bbase ?layer\b/.test(s)) return 'Active Layer';
  return '';
}

/** Waterproof OUTERWEAR, read from the item's own words: a waterproof jacket
 *  is a Shell, waterproof trousers are Bottoms (never a shell just because the
 *  fabric is waterproof), and 'waterproof storage bag' matches neither. */
function _importWaterproof(text) {
  if (!/\b(waterproof|water[- ]?repellent|water[- ]?resistant|impermeable|rainproof|hardshell|rainwear)\b/.test(text)) return '';
  if (/\b(pants?|trousers?|shorts?|leggings?|tights?)\b/.test(text)) return 'Bottoms';
  if (/\b(jackets?|coats?|anoraks?|smocks?|parkas?)\b/.test(text)) return 'Shell';
  return '';
}

/**
 * Map a CSV's category vocabulary onto this taxonomy's canonical pair.
 *
 * @param {string} rawCategory the row's category cell, as exported
 * @param {string} [contextText] name + description + title, for the two rules
 *   that cannot be answered by a construction word (pet kit, waterproof
 *   outerwear)
 * @returns {{category: string, subcategory: string}|null} canonical pair in
 *   stored shape, or null when nothing here is confident — the caller decides
 *   whether its detector or 'Other' answers next.
 */
function classifyImportCategory(rawCategory, contextText) {
  const raw = _importLabel(rawCategory);
  const text = _importLabel(contextText);
  const both = (raw + ' ' + text).trim();

  // A pet's kit is filed by the animal, not by the object's shape: a dog bowl
  // is Companion gear rather than Cookware, and a dog jacket is not a Shell.
  if (/\b(dogs?|pets?|puppy|puppies)\b/.test(both)) return _importPair('Companion', 'Dog Gear');

  const waterproof = _importWaterproof(both);
  if (waterproof) return _importPair('Clothing', waterproof);

  const layer = _importLayer(raw);
  if (layer) return _importPair('Clothing', layer);

  // An EXACT canonical label is already ours — match it before the vocabulary
  // table so 'Cook & Hydration' is not read as the word 'hydration' inside it.
  // 'Backpack' is the exception: its rule below answers with the Pack sub, which
  // is the sub a stored pack carries.
  // The category cell names the GROUP, not the garment's layer: a "Clothing"
  // column plus a name like "… Windbreaker …" arrived with no subcategory, so a
  // windbreaker never reached the Shell column (user report 2026-11-23). The
  // NAME may answer the SUB — but only with a rule from the SAME category, so a
  // description mentioning socks cannot refile a tent.
  const subFromName = (catKey) => {
    if (!text) return '';
    for (let i = 0; i < IMPORT_CATEGORY_RULES.length; i++) {
      const rule = IMPORT_CATEGORY_RULES[i];
      if (rule.category === catKey && rule.re.test(text)) return rule.sub;
    }
    return '';
  };

  if (raw) {
    const exact = Object.keys(CATEGORIES).filter((k) => _importLabel(k) === raw)[0];
    if (exact && exact !== 'Backpack') {
      const own = subFromName(exact);
      if (own) return _importPair(exact, own);
      /* A heading can outlive the sub it used to file: 'Hygiene' moved from
         Essentials to Other (user request 2026-11-26), so an Essentials sheet's
         toothbrush row would otherwise keep the heading and lose its section.

         This is stated ONLY for that moved sub, not as a general "another
         category's rule may refile" pass: a description's words must never
         refile a row's own group (a Clothing row whose notes mention socks is
         still Clothing). The rule is read from the table, never re-typed. */
      if (exact === 'Essentials') {
        const moved = IMPORT_CATEGORY_RULES.filter(
          (r) => r.category === 'Other' && r.sub === 'Hygiene' && r.re.test(text))[0];
        if (moved) return _importPair('Other', 'Hygiene');
      }
      return _importPair(exact, '');
    }
    if (exact === 'Backpack') {
      // Backpack accessories (rain cover, liner, bottle holder) are filed under
      // Backpack but not as the pack itself. Prefer a specific Backpack sub from
      // the name; fall back to Pack.
      if (text) {
        for (let i = 0; i < IMPORT_CATEGORY_RULES.length; i++) {
          const rule = IMPORT_CATEGORY_RULES[i];
          if (rule.category !== 'Backpack' || rule.sub === 'Pack') continue;
          if (rule.re.test(text)) return _importPair('Backpack', rule.sub);
        }
      }
      return _importPair('Backpack', 'Pack');
    }
  }

  // Only the row's own CATEGORY is matched by the vocabulary table. Words in a
  // description ('spare socks', 'fits a 2-person tent') describe the item;
  // they do not name its group.
  for (let i = 0; i < IMPORT_CATEGORY_RULES.length; i++) {
    const rule = IMPORT_CATEGORY_RULES[i];
    if (rule.re.test(raw)) return _importPair(rule.category, rule.sub);
  }

  // Already one of ours ('Clothing', 'Shelter', 'Tent', 'Cook & Hydration'):
  // the category carries over as written and the caller keeps the item's own
  // subcategory, if the CSV has one.
  if (raw) {
    const key = normalizeCategory(rawCategory);
    if (isCanonical(key)) {
      if (key === 'Backpack') {
        if (text) {
          for (let i = 0; i < IMPORT_CATEGORY_RULES.length; i++) {
            const rule = IMPORT_CATEGORY_RULES[i];
            if (rule.category !== 'Backpack' || rule.sub === 'Pack') continue;
            if (rule.re.test(text)) return _importPair('Backpack', rule.sub);
          }
        }
        return _importPair('Backpack', 'Pack');
      }
      return _importPair(key, subFromName(key));
    }
  }

  // No category column at all: the item's name is the only signal there is, so
  // run the same ordered vocabulary over it (a row called 'Merino Socks' is
  // still a pair of socks).
  if (!raw && text) {
    for (let i = 0; i < IMPORT_CATEGORY_RULES.length; i++) {
      if (IMPORT_CATEGORY_RULES[i].re.test(text)) {
        return _importPair(IMPORT_CATEGORY_RULES[i].category, IMPORT_CATEGORY_RULES[i].sub);
      }
    }
  }
  return null;
}

/**
 * Which canonical pair an item's OWN NAME names — the name-only half of
 * `classifyImportCategory`, for a stored row that says nothing specific.
 *
 * A row filed `Other` with no subcategory is the taxonomy's "nothing more
 * specific" answer, not a claim about the item: the gear dialog's create
 * fallback, the pack's missing-item rows and an import all land there. When
 * the row's own words name a group, that is strictly more specific and is
 * what the item should be filed under (user report 2026-11-24: a "… Windbreaker
 * running jacket …" stored as Other, while the name detector had already
 * answered Clothing › Shell). The table is the import one, so the two paths
 * cannot disagree about what a name means.
 *
 * Deliberately declines — returns null — when the name's answer is `Other`
 * (a shoe cover, personal electronics): "nothing more specific" is what the
 * stored row already says, so there is nothing to move it to.
 */
function classifyItemName(name) {
  const text = _importLabel(name);
  if (!text) return null;
  // A pet's kit is filed by the animal, not by the object's shape — the same
  // rule (and the same reason) as `classifyImportCategory`.
  if (/\b(dogs?|pets?|puppy|puppies)\b/.test(text)) return _importPair('Companion', 'Dog Gear');
  for (let i = 0; i < IMPORT_CATEGORY_RULES.length; i++) {
    const rule = IMPORT_CATEGORY_RULES[i];
    if (!rule.re.test(text)) continue;
    if (rule.category === 'Other') return null;
    return _importPair(rule.category, rule.sub);
  }
  return null;
}

// Shelter elements — subcategory tokens (or name fragments) that force a
// legacy 'Sleep' item into the 'Shelter' group. Kept here (not duplicated as
// `if (cat === 'shelter')` special cases in consumers) so the reclassification
// is one reviewed, tested place.
const SHELTER_SUB_TOKENS = Object.freeze(['tent', 'tarp', 'bivy', 'bivvy', 'groundsheet', 'ground sheet', 'footprint', 'stake', 'shelter']);
const SHELTER_NAME_RE = /tent|tarp|bivy|bivvy|shelter|groundsheet|ground sheet|footprint|pyramid|tarptent|\bmid\b|stake/i;

// First-token alias matchers (raw label → canonical key). Order matters: the
// first match wins, and the more specific prefixes must come before broader
// ones. `_normalize` strips a leading number/separator (the weight-estimate
// fixture's '01. Clothing - …' style keys) before matching.
const ALIASES = [
  // Before the broader prefixes: a stored category is the emoji-suffixed
  // 'Backpack 🎒', and `Backpack` is now a canonical key, so `label/icon/color/
  // subs` must resolve it instead of falling back to the raw label (which is
  // what made the new category's own descriptor unreachable by its own id).
  { re: /^backpack/i, key: 'Backpack' },
  { re: /^mochila/i, key: 'Backpack' },
  { re: /^cloth/i, key: 'Clothing' },
  { re: /^ropa/i, key: 'Clothing' },
  { re: /^comp/i, key: 'Companion' },
  { re: /^dog/i, key: 'Companion' },
  { re: /^pet/i, key: 'Companion' },
  { re: /^compa[ñn]ero/i, key: 'Companion' },
  { re: /^shelter/i, key: 'Shelter' },
  { re: /^tent/i, key: 'Shelter' },
  { re: /^refugio/i, key: 'Shelter' },
  { re: /^sleep/i, key: 'Sleep' },
  { re: /^dormir/i, key: 'Sleep' },
  { re: /^nutr/i, key: 'Cook & Hydration' },
  { re: /^cook/i, key: 'Cook & Hydration' },
  { re: /^food/i, key: 'Cook & Hydration' },
  { re: /^hydr/i, key: 'Cook & Hydration' },
  { re: /^cocina/i, key: 'Cook & Hydration' },
  { re: /^hidrat/i, key: 'Cook & Hydration' },
  { re: /^essent/i, key: 'Essentials' },
  { re: /^esencial/i, key: 'Essentials' },
  { re: /^gear/i, key: 'Essentials' },
  { re: /^med/i, key: 'Essentials' },
  { re: /^other/i, key: 'Other' },
  { re: /^otro/i, key: 'Other' },
];

/** Strip a leading numeric prefix + emoji + punctuation from a raw label so
 *  '01. Clothing - Layer 1 (Thermal)' and 'Clothing 🧥' both match the
 *  'Clothing' alias. */
function _strip(raw) {
  return String(raw == null ? '' : raw)
    // drop a leading numbered prefix like '01. ' or '09. '
    .replace(/^\s*\d+\.\s*/, '')
    .trim();
}

/** Canonicalize a raw category label to a canonical key. Unknown labels are
 *  returned as their raw (trimmed) text so distinct legacy groups are never
 *  merged under a misleading first-token header. */
function normalizeCategory(raw) {
  const s = _strip(raw);
  if (!s) return 'Other';
  for (let i = 0; i < ALIASES.length; i++) {
    if (ALIASES[i].re.test(s)) return ALIASES[i].key;
  }
  return s;
}

function isCanonical(key) {
  return Object.prototype.hasOwnProperty.call(CATEGORIES, key);
}

function _tokenSegments(sub) {
  const tokens = Array.isArray(sub)
    ? sub.map((s) => String(s).trim()).filter(Boolean)
    : (typeof sub === 'string' && sub.trim()
        ? sub.split(';').map((s) => String(s).trim()).filter(Boolean)
        : []);
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    // Normalize FIRST: a retired subcategory (Clothing's 'Accessories') must be
    // read as the sub that replaced it here too, or `resolveCategory`'s
    // unique-owner rule would see 'Accessories' inside a Clothing row, find it
    // owned by Sleep, and relocate a pair of sunglasses into the Sleep group.
    const parts = normalizeSubcategory(String(tokens[i])).split('>');
    const last = (parts[parts.length - 1] || '').trim();
    if (last) out.push(last);
  }
  return out;
}

function _isShelterSub(sub) {
  const segs = _tokenSegments(sub);
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i].toLowerCase();
    for (let j = 0; j < SHELTER_SUB_TOKENS.length; j++) {
      if (seg === SHELTER_SUB_TOKENS[j] || seg.indexOf(SHELTER_SUB_TOKENS[j]) >= 0) return true;
    }
  }
  return false;
}

/** Does `sub` name a canonical subcategory of `catKey`? Case-insensitive, and
 *  segment-wise — a stored 'Clothing 🧥>Sun Protection' is compared on its last
 *  segment, which is what `normalizeSubcategory` itself rewrites. */
function _hasSub(catKey, segs) {
  const m = CATEGORIES[catKey];
  if (!m || !segs.length) return false;
  return m.subs.some((s) => {
    const t = String(s).trim().toLowerCase();
    return segs.some((seg) => seg.toLowerCase() === t);
  });
}

/** The ONE canonical category other than `exceptKey` whose subs own a segment
 *  of `sub`, or null when none does — or when more than one does. Ambiguity is
 *  a real answer here and must stay one: 'Bottoms' is a sub of BOTH Clothing
 *  and Sleep, so a guess would move items between groups on a coin flip. */
function _subOwnerExcept(sub, exceptKey) {
  const segs = _tokenSegments(sub);
  if (!segs.length) return null;
  // A token one category RETIRED keeps its meaning in the category that still
  // declares it ('Accessories' is Sleep's), so it cannot decide where a bare
  // row belongs: seeing it would relocate a generic accessory row into Sleep.
  // Declining is the same answer the old ambiguity gave, and it is why this is
  // read from the retirement map rather than restated.
  const retired = [];
  Object.keys(CATEGORY_SUBCATEGORY_ALIASES).forEach((parent) => {
    Object.keys(CATEGORY_SUBCATEGORY_ALIASES[parent]).forEach((token) => retired.push(token));
  });
  if (segs.some((seg) => retired.indexOf(String(seg).trim().toLowerCase()) !== -1)) return null;
  // 'Other' is the taxonomy's "nothing more specific" token, not a claim on a
  // category. Backpack publishes it as a sub (Pack / Pack Liner / Waterproof
  // Cover / Other), which made every `… > Other` row a Backpack row: the
  // Multi-tool reloaded as a pack and lost its 'Other · Kit' caption, and an
  // unclassified row could never reach its own category again.
  if (segs.some((seg) => String(seg).trim().toLowerCase() === 'other')) return null;
  let owner = null;
  for (const k of Object.keys(CATEGORIES)) {
    if (k === exceptKey || k === 'Other') continue;
    if (!_hasSub(k, segs)) continue;
    if (owner && owner !== k) return null;
    owner = k;
  }
  return owner;
}

/** Resolve an item's category, taking its subcategory + name into account.
 *  Legacy 'Sleep' items whose subcategory is a shelter element are
 *  reclassified into 'Shelter' (the pre-migration data stored tents as
 *  'Sleep 🛌 > Tent'). */
function resolveCategory(item) {
  if (!item) return 'Other';
  const key = normalizeCategory(item.category);
  if (key === 'Sleep') {
    // A STATED SUB THAT BELONGS TO SLEEP IS THE ANSWER (user report 2026-12-10:
    // "the assigned category and subcategory is the only source of truth …
    // don't guess subcategories after an item is imported and assigned a
    // category and subcategory"). A "Survival Emergency Silver Mat/tarp" the
    // reader filed Sleep › Accessories (and whose tarp tag they then removed)
    // was re-routed to Shelter › Tarp in every badge and every matrix column,
    // because the NAME mentions the tarp it can double as. The importer and the
    // edit dialog both write an explicit category + subcategory; once they have,
    // the name is not evidence against them. The name rule below therefore only
    // answers a row whose filing says nothing (an empty or non-Sleep sub) — the
    // legacy 'Sleep 🛌 > Tent' shape is already caught by the sub test above.
    const segs = _tokenSegments(item.subcategory);
    if (_hasSub('Sleep', segs)) return 'Sleep';
    if (_isShelterSub(item.subcategory)) return 'Shelter';
    const name = ((item.name || item.item) || '').toString();
    if (SHELTER_NAME_RE.test(name)) return 'Shelter';
  }
  // Backpack-as-gear: the explicit flag wins, then a standalone Backpack
  // category, then the legacy `Essentials 🧭>Pack` sub — all four answer the
  // same category, so a viewer never sees a pack under Essentials.
  //
  // …EXCEPT for a device MOUNT. The flag is derived from the name by the edit
  // dialog, so "Backpack Camera Holder Clip" carried `isBackpack: true` and
  // answered Backpack here long after it was filed Other > Electronics — it
  // is a 70 g clip, not the trip's pack (user report 2026-12-10). A name that
  // names a device AND the accessory that carries it never answers the pack.
  // A row FILED as the pack keeps the flag: "Osprey Backpack with bottle
  // holder" names a device and an accessory word and is still a pack.
  if (item.isBackpack === true
    && !(isDeviceAccessoryName(item.name || item.item)
      && key !== BACKPACK.key && key.indexOf('🎒') === -1
      && !isBackpackSubcategory(item.subcategory))) return BACKPACK.key;
  if (key === BACKPACK.key || key.indexOf('🎒') !== -1) return BACKPACK.key;
  if (key === 'Essentials' && isBackpackSubcategory(item.subcategory)) return BACKPACK.key;
  // 'Hygiene' moved from Essentials to Other (user request 2026-11-26). The
  // generic unique-owner rule below cannot answer it: that rule skips 'Other'
  // on purpose, because a catch-all must not claim a row by its name. A row
  // saved while the sub lived in Essentials therefore needs this ONE explicit
  // relocation, exactly like the `Essentials 🧭>Pack` → Backpack rule above.
  if (key === 'Essentials'
    && _tokenSegments(item.subcategory).some((seg) => seg.toLowerCase() === 'hygiene')) return 'Other';
  // A subcategory that names a canonical sub of ANOTHER category — and none of
  // this category's own — decides the category.
  //
  // This is the general form of the Sleep→Shelter rule above, and it exists
  // because the category field alone is not trustworthy for every stored row.
  // An item saved as `Clothing 🧥 > Sun Protection` (a sunscreen is a very
  // ordinary thing to file beside the socks while adding gear, and the
  // edit dialog falls back to the FIRST main category — Clothing — for any
  // create with an empty or invalid prefill) used to render as an orphan at
  // the BOTTOM of the Clothing group: `_rowSub` finds no match among
  // Clothing's subs, so the row skipped every section and landed in the flat
  // tail, which paints immediately after the last section. Measured: Clothing
  // rendered Accessories → Gloves → Active Layer → Static → Shell → Bottoms →
  // Socks → Shoes, then `Sunscreen SPF50` with no section of its own, while
  // the Essentials group's Sun Protection section was gone (user report:
  // "after ankle liner socks (socks) the rest are still showing under
  // clothing … i.e. sunscreen"). The item is not misplaced data any more than
  // a pre-migration tent was — it is the same rule the taxonomy already
  // applies to one category, applied to all of them.
  //
  // Three rules keep this a correction rather than a guess:
  //   • it only runs when the stored category is CANONICAL — a distinct legacy
  //     label ('Footwear', 'Accessory') is never merged into another group;
  //   • it only runs when the sub matches NONE of this category's own subs, so
  //     a deliberately stored 'Clothing > Active Layer' never moves;
  //   • it only runs on a UNIQUE other owner (see `_subOwnerExcept`).
  if (isCanonical(key)) {
    const segs = _tokenSegments(item.subcategory);
    if (segs.length && !_hasSub(key, segs)) {
      const owner = _subOwnerExcept(item.subcategory, key);
      if (owner) return owner;
    }
  }
  return key;
}

function meta(key) {
  const k = normalizeCategory(key);
  return CATEGORIES[k] || null;
}

// Resolvers keep UNKNOWN categories as their raw label (they are not
// canonical, so there is no enum entry) — distinct legacy groups must not be
// collapsed into 'Other'. Only the icon/color fall back to a neutral default.
function label(key) {
  const m = meta(key);
  return m ? m.label : normalizeCategory(key);
}

function icon(key) {
  const m = meta(key);
  return m ? m.icon : '📦';
}

function color(key) {
  const m = meta(key);
  return m ? m.color : '#94a3b8';
}

/* ── Subcategory tints ────────────────────────────────────────────────
   A subcategory does not own a colour of its own: it borrows its CATEGORY's
   hue and takes one shade of it, so a category reads as one family (Head and
   Gloves are two blues of Clothing, not a sky blue and a pink). The ramp is
   index-based over the canonical `subs` order, which makes it deterministic:
   the closet group band, the pack detail badge and every other surface that
   asks this function paint the SAME shade for the same sub. Before this the
   pack used the layer-strip role colour while the closet used the flat
   category tint, so one subcategory had two unrelated colours. */
function _hexToHsl(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h: h, s: s * 100, l: l * 100 };
}

function _hslToHex(h, s, l) {
  const hh = (((h % 360) + 360) % 360) / 360;
  const ss = Math.min(100, Math.max(0, s)) / 100;
  const ll = Math.min(100, Math.max(0, l)) / 100;
  const ch = (n) => {
    const k = (n + hh * 12) % 12;
    const a = ss * Math.min(ll, 1 - ll);
    return Math.round((ll - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255)
      .toString(16).padStart(2, '0');
  };
  return '#' + ch(0) + ch(8) + ch(4);
}

/** The canonical shade of a subcategory: `key` may be the category key or a
 *  full 'Parent>Sub' token, and `sub` the sub name (optional then). Returns the
 *  category colour for an unknown/empty sub, so a caller never paints a
 *  neighbour category's hue. */
function subColor(key, sub) {
  const rawKey = String(key == null ? '' : key).trim();
  const catPart = rawKey.indexOf('>') !== -1 ? rawKey.split('>')[0].trim() : rawKey;
  const rawSub = String(sub == null ? '' : sub).trim()
    || (rawKey.indexOf('>') !== -1 ? rawKey.split('>').slice(1).join('>').trim() : '');
  const catKey = normalizeCategory(catPart);
  const m = meta(catKey);
  const base = m ? m.color : '#94a3b8';
  const list = (m && Array.isArray(m.subs)) ? m.subs : [];
  const segs = _tokenSegments(rawSub);
  const want = (segs.length ? segs[segs.length - 1] : rawSub).toLowerCase();
  const idx = want ? list.findIndex((s) => String(s).toLowerCase() === want) : -1;
  if (idx < 0 || !list.length) return base;
  const hsl = _hexToHsl(base);
  if (!hsl) return base;
  const t = list.length > 1 ? idx / (list.length - 1) : 0;
  // Same hue family (a narrow rotation), graded light → deep so neighbouring
  // subs are visibly different. Saturation gets a floor so a low-chroma
  // category (Other is slate) still separates its subs by more than lightness.
  const hue = hsl.h - 10 + 20 * t;
  const sat = Math.min(94, Math.max(24, hsl.s + 6 - 12 * t));
  const lig = 79 - 22 * t;
  return _hslToHex(hue, sat, lig);
}

// THE ARRAY IS THE ORDER. This used to re-sort every category A–Z (with
// "Other"/"Others" pinned last), on the theory that a reader-side sort could
// not be argued with. It could not be argued with — which is why the one
// category whose order is deliberately NOT alphabetical was silently drawn in
// the wrong order everywhere at once: re-sorting here overwrote what the entry
// authored, so a corrected `subs` list changed nothing on screen (user report
// 2026-12-11: "make sure the subcategories are shown in the right order
// (canonical order)").
//
// The entries above are the ONE order now: A–Z with "Other" last for every
// category whose parts have no sequence (the reader can scan them), and Sleep's
// physical ladder (pad → bag → top → bottoms → accessories) for the one whose
// parts are packed in an order. `GearTaxonomy.tests.js` pins both halves, so a
// stray sub still fails a test rather than rendering out of place.
function subs(key) {
  const m = meta(key);
  if (!m) return [];
  // Authored order, with the catch-all pinned last: "Other" is not a primary
  // pick, so it never leads a list and never becomes the auto-selected default
  // — that half of the old rule survives, and nothing else does.
  const out = [];
  const others = [];
  for (const s of m.subs) {
    if (/^others?$/i.test(String(s))) others.push(s);
    else out.push(s);
  }
  return out.concat(others);
}

/** The emoji-suffixed STORAGE id ('Clothing 🧥', 'Cook & Hydration 🍳',
 *  'Shelter ⛺') — the format the gear edit dialog + detection service persist
 *  in the closet/database. Distinct from the bare display key used for group
 *  headers. */
function storageId(key) {
  const m = meta(key);
  return m ? (m.label + ' ' + m.icon) : normalizeCategory(key);
}

/** Rewrite a stored subcategory value's PARENT segment, keeping every sub
 *  token and the value's shape (array stays an array, a ';'-joined string
 *  stays a string). A token with no `>` carries no parent to rewrite and is
 *  left alone — inventing one would fabricate a subcategory. */
function reparentSubcategoryValue(value, toParent) {
  const one = (s) => {
    const str = String(s == null ? '' : s);
    const gt = str.lastIndexOf('>');
    if (gt < 0) return str;                       // bare token: no parent to move
    const sub = str.slice(gt + 1).trim();
    return sub ? (toParent + '>' + sub) : str;    // an empty sub says nothing — keep it
  };
  if (Array.isArray(value)) return value.map(one).filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    return value.split(';').map(one).filter(Boolean).join(';');
  }
  return value;
}

/** The WRITE side of `resolveCategory`, for the one mispairing it corrects.
 *
 *  `resolveCategory` is the READ answer — "which group does this row belong
 *  in" — and every seam that groups from the raw stored label (the Gear
 *  Closet's `_computeGroups` reads `_catLabel(item.category)`, the Gear
 *  Optimizer's `_catKeyFor` matches the raw string) answers a DIFFERENT
 *  question from a different copy of the rule. A row stored as
 *  `Clothing 🧥 > Sun Protection` therefore lands in the pack's Essentials
 *  group and the closet's Clothing group at the same time, which is worse than
 *  the orphan flat tail that started this: two surfaces, two answers, one row.
 *
 *  This returns the pair that makes the stored value say what every surface
 *  already resolved it to — the canonical storage id of the owning category,
 *  plus the subcategory tokens re-parented under it (`Clothing 🧥>Sun
 *  Protection` → `Essentials 🧭>Sun Protection`), exactly as the gear edit
 *  dialog re-parents a legacy `Sleep 🛌>Tent`. It is the same rule and the
 *  same ambiguity guard `resolveCategory` uses, reached through the same two
 *  helpers — so the read answer and the stored answer cannot drift.
 *
 *  @returns {{category: string, subcategory: *}|null} null when the stored
 *    pair is already correct, so a caller can dirty-detect and stay idempotent.
 */
function correctedCategoryPair(item) {
  if (!item) return null;
  const key = normalizeCategory(item.category);
  if (!isCanonical(key)) return null;              // a legacy label keeps its own group
  const segs = _tokenSegments(item.subcategory);
  if (!segs.length || _hasSub(key, segs)) return null;   // nothing mispaired
  // 'Hygiene' moved from Essentials to Other (user request 2026-11-26). The
  // unique-owner rule skips 'Other' by design, so the relocation is stated
  // here: the one-pass heal must REWRITE the stored pair, not merely render
  // around it.
  if (key === 'Essentials' && segs.some((seg) => seg.toLowerCase() === 'hygiene')) {
    return {
      category: storageId('Other'),
      subcategory: reparentSubcategoryValue(item.subcategory, storageId('Other')),
    };
  }
  const owner = _subOwnerExcept(item.subcategory, key);
  if (!owner) return null;                         // ambiguous / unowned → decline
  // The Backpack rules own the pack; never re-parent a pack row here (the
  // heal that relocates those is appDataStore's, and it drops the 'Pack' sub).
  if (owner === BACKPACK.key) return null;
  return {
    category: storageId(owner),
    subcategory: reparentSubcategoryValue(item.subcategory, storageId(owner)),
  };
}

const GearTaxonomy = {
  ORDER,
  CATEGORIES,
  BACKPACK,
  BACKPACK_SUB_TOKENS,
  isBackpackSubcategory,
  SUBCATEGORY_ALIASES,
  normalizeCategory,
  reparentSubcategoryValue,
  correctedCategoryPair,
  normalizeSubcategory,
  normalizeSubcategoryValue,
  CANONICAL_ACTIVITIES,
  normalizeActivityToken,
  normalizeActivityValue,
  classifyImportCategory,
  classifyItemName,
  accessorySubForName,
  isDeviceAccessoryName,
  retargetSubcategoryValue,
  resolveCategory,
  isCanonical,
  label,
  icon,
  iconName,
  iconSvg,
  subIconName,
  subIconSvg,
  CATEGORY_ICON_NAMES,
  SUBCATEGORY_ICON_NAMES,
  color,
  subColor,
  subs,
  storageId,
};

if (typeof window !== 'undefined') {
  window.GearTaxonomy = GearTaxonomy;
}

export { GearTaxonomy };
