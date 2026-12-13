/**
 * gear-detection.mjs — Gear Detection Service (the 🪄 Auto-Fill brain).
 * ============================================================================
 *
 * THE star feature: given a free-text item name like
 *     "adidas t shirt merino blue"
 * this service resolves:
 *   • category  → "Clothing 🧥" (data-driven rule table, first match wins)
 *   • brand     → "Adidas" (brand dictionary + first-word heuristic)
 *   • weight    → ~150 g (sub-type defaults → fixtures/gear-weight-estimates.json5
 *                        → per-category fallback)
 *   • photoUrl  → '' (resolved async by the dialog via the server-owned
 *                  /api/providers/image-search adapter — the ACTUAL first
 *                  match's direct image URL, never a Google Images search)
 *   • productUrl→ Google product search (https, fully URL-encoded)
 *
 * WHY A SEPARATE SERVICE FILE:
 *   The previous matcher was a monolithic if/else chain inside
 *   GearEditDialog.html — hard to maintain and impossible to grow. This module
 *   is data-driven (rules/brands/weights are plain data, easy to extend) and
 *   unit-testable in isolation. GearEditDialog is a thin consumer.
 *
 * CONTRACT:
 *   • NO `import` statements (GAS include-pipeline gotcha — this file is
 *     inlined into index-shell.html next to the gear action layer).
 *   • Attaches `window.globalGearDetection` with a single public method:
 *       detect(name) → null | {
 *         name, brand, category, subCategory, weightType, bestForTemp,
 *         bestForActivity, tags, weightEstimateGrams, weightLabel, photoUrl,
 *         productUrl, query
 *       }
 *   • subCategory mirrors the gear dialog's subcategory taxonomy (the
 *     'Parent>Sub' token second half, e.g. 'Sleep 🛌' → 'Pad'/'Tent'/'Bag'),
 *     so Auto-Fill can select the exact subcategory, not just the first one.
 *   • Weight sources, in priority order:
 *       1. SUB_WEIGHTS — curated sub-type defaults (grams)
 *       2. GEAR_WEIGHT_ESTIMATES — the canonical fixture inlined by the build
 *          as `window.GEAR_WEIGHT_ESTIMATES` (kg → grams, most specific match)
 *       3. CATEGORY_FALLBACK_G — coarse per-category average
 *   • Category labels/weightType/bestForTemp/tags mirror the dialog's pill
 *     registry so every recommendation has a real pill to click.
 *   • bestForTemp/bestForActivity prefer EXPLICIT evidence in the item's own
 *     text — a comfort range ("Comfort zone: 11º to 6º", "comfort from 5°C
 *     to -5°C", "<3º", ">10º") and an activity word ("running shirt",
 *     "bikepacking jersey") — and only then fall back to the name heuristics.
 *   • tempBandsFor(text) / activitiesFor(text) expose those same parsers, so
 *     an import column written in the file's own words can be normalized to
 *     the app's vocabulary instead of being stored as prose.
 *   • weightType (0 carry / 1 worn / 2 consumable) is read from expressed
 *     intent in the text ('worn weight', 'consumable', 'carried in pack')
 *     before falling back to the category's default, and a waterproof
 *     construction ('waterproof', 'Gore-Tex', 'hardshell', 'taped seams')
 *     adds the 'waterproof' tag the closet filters on plus a `waterproof`
 *     boolean on the result.
 *
 * Extending: add a rule to CATEGORY_RULES, a name to BRANDS, a weight to
 * SUB_WEIGHTS — that's it. Tests live in gear-detection.tests.js.
 */
(function () {
  'use strict';

  // ─────────────────────────────────────────────────────────────────────
  // 1. CATEGORY RULES — ordered, first match wins (order matters: keep the
  //    sleep→shelter→pack→clothing→cook→hydration→electronics→essentials→
  //    tools→navigation precedence from the original matcher).
  // ─────────────────────────────────────────────────────────────────────
  var CATEGORY_RULES = [
    {
      category: 'Sleep 🛌', subCategory: 'Accessories', weightType: 0,
      tags: ['sleep', 'insulation'],
      regex: /sleeping bag liner|sleep liner/i
    },
    {
      category: 'Sleep 🛌', subCategory: 'Bag', weightType: 0, bestForTemp: 'range0_2',
      tags: ['sleep', 'insulation'],
      regex: /sleeping bag|mummy|quilt|down bag|topquilt|underquilt|sleep sack|liner bag/i
    },
    {
      category: 'Sleep 🛌', subCategory: 'Accessories', weightType: 0,
      tags: ['sleep', 'accessories'],
      regex: /\bpillow\b|\bseating\b|\bseat pad\b|\bsit pad\b|\bcamp seat\b/i
    },
    {
      category: 'Sleep 🛌', subCategory: 'Pad', weightType: 0,
      tags: ['sleep', 'pad'],
      regex: /\bpad\b|\bmat\b|mattress|neoair|xlite|xtherm|tensor|zlite|switchback|flexmat|air pad|foam pad|sleeping pad/i
    },
    {
      // SLEEP CLOTHING IS SLEEP GEAR, NOT DAYWEAR (user report 2026-12-10:
      // "missing sleep bottoms"). A "Thermal Sleep Leggings" is what an
      // overnight trip wears INSIDE the bag, and the pack asks for it as
      // Sleep's own `bottom` role — but 'leggings'/'shorts'/'tee' fired the
      // Clothing rules below, so the pair was filed as daywear. The loop that
      // closed was: the pack recommended a sleep bottom, the reader added it,
      // the closet filed it under Clothing, and the Sleep requirement still read
      // "missing" while the pair counted as the day's Bottoms. Ordered BEFORE
      // every Clothing rule, and after the bag/pad ones so a sleeping bag liner
      // still files as a Bag. `sleep(?:ing)?` must be a WORD.
      category: 'Sleep 🛌', subCategory: 'Bottoms', weightType: 0,
      tags: ['sleep'],
      regex: /(?=.*\bsleep(?:ing)?\b)(?=.*\b(?:bottoms?|leggings?|leggins?|tights?|pants?|shorts?)\b)/i
    },
    {
      category: 'Sleep 🛌', subCategory: 'Top', weightType: 0,
      tags: ['sleep'],
      regex: /(?=.*\bsleep(?:ing)?\b)(?=.*\b(?:tops?|tees?|shirts?|t-?shirts?|hoodies?|long sleeves?)\b)/i
    },
    {
      category: 'Sleep 🛌', subCategory: 'Accessories', weightType: 0,
      tags: ['sleep', 'accessories'],
      regex: /(?=.*\bsleep(?:ing)?\b)(?=.*\b(?:masks?|eye masks?|earplugs?|ear plugs?|socks?|booties)\b)/i
    },
    {
      // A PHONE HOLDER IS NOT A TENT STAKE. The Stakes rule used to carry a bare
      // `\bclips?\b`, so "Bike Mobile Holder Clip" imported as Shelter › Stakes
      // (user report 2026-12-06: "this is a ´others´ category not a shelter->
      // stakes"). A mount/clip that carries a phone, camera or light on a bike,
      // handlebar or helmet is an accessory for that device — the Electronics
      // bucket already holds exactly those. Ordered BEFORE Shelter, so the row
      // never reaches a rule that only saw the word "clip".
      category: 'Other 📦', subCategory: 'Electronics', weightType: 0,
      tags: ['electronics'],
      regex: /\b(?:phone|mobile|smartphone|cell ?phone|camera|gopro|action cam(?:era)?|light)\s+(?:mount|holder|clip|bracket|cradle|clamp)\b|\b(?:bike|bicycle|handlebar|helmet|stem)\s+(?:phone\s+)?(?:mount|holder|clip|bracket|cradle)\b/i
    },
    {
      category: 'Shelter ⛺', subCategory: 'Groundsheet', weightType: 0,
      tags: ['sleep', 'shelter'],
      regex: /footprint|groundsheet|ground sheet|polycro|tyvek/i
    },
    {
      category: 'Shelter ⛺', subCategory: 'Stakes', weightType: 0,
      tags: ['sleep', 'shelter'],
      // A BARE "cord" OR "clip" IS NOT A TENT STAKE. `\bcords?\b` / `\bclips?\b`
      // matched any product blurb that mentioned a drawcord or a phone clip, and
      // this rule sits near the TOP of the table, so a pair of running tights
      // whose notes said "an elastic belt with a cord" imported as
      // Shelter › Stakes (user report 2026-12-06: "this was imported as a
      // shelter->stakes. but it is a clothing->bottom item"). The words that
      // name PITCHING GEAR stay; the generic nouns have to be qualified.
      regex: /\bstakes?\b|\btent stakes?\b|\bpegs?\b|\bshepherd'?s? hooks?\b|\bguylines?\b|\bguy lines?\b|\b(guy|shock|bungee)\s+cords?\b|\btent clips?\b|\b(guy|tent|line)\s+clips?\b|\btensioners?\b/i
    },
    {
      category: 'Shelter ⛺', subCategory: 'Bivy', weightType: 0,
      tags: ['sleep', 'shelter'],
      regex: /\bbivy\b|\bbivvy\b/i
    },
    {
      category: 'Shelter ⛺', subCategory: 'Tarp', weightType: 0,
      tags: ['sleep', 'shelter'],
      regex: /\btarp\b|tarptent|tarp tent/i
    },
    {
      category: 'Shelter ⛺', subCategory: 'Tent', weightType: 0,
      tags: ['sleep', 'shelter'],
      regex: /\btent\b|hubba|duplex|triplex|altaplex|palace|fly creek|copper spur|zpacks|\bshelter\b|pyramid|\bmid\b|tent pole/i
    },
    {
      category: 'Essentials 🧭', weightType: 0,
      tags: ['essentials', 'safety'],
      regex: /bear canister|bear bag|ursack|bearvault|bear vault|garcia/i
    },
    {
      // THE PACK'S ACCESSORIES BUY BEFORE THE PACK ITSELF. A liner goes INSIDE
      // the bag and a cover goes OVER it; both belong to the Backpack category's
      // own subs. They are matched BEFORE the backpack rule, because a product
      // names where its accessory goes: "Backpack Naturehike - Rain Cover"
      // starts with the word "backpack", and with the backpack rule first it
      // filed as Backpack › Pack — the row said Pack on screens where the thing
      // is a cover, and it inherited the `isBackpack` flag, so the Specs drawer
      // offered it a comfort load it does not have (user report 2026-12-10: "it
      // shows that it is in the PACK subcategory but it is not true; it is in
      // the pack liner subcategory"). Order is this table's rule: the earlier,
      // more specific entry wins.
      //
      // A REFUSE BAG LEADS THAT LIST, because it is the loosest of the three: a
      // trash bag goes inside the pack, so it is Backpack kit, but it is NOT a
      // purpose-made liner — it files under Backpack › Other (user report
      // 2026-12-10: a "Backpackack Liner (Trash bag)" sat in Essentials › First
      // Aid, because the generic `backpack|duffel|…→Essentials` rule fired on the
      // word "Backpack" inside "Backpackack": "this recommendation should be a
      // backpack-others instead of essentials-first aid"). First, so a name that
      // says 'trash bag' answers Other before the liner rule can claim it.
      category: 'Backpack 🎒', subCategory: 'Other', weightType: 0,
      tags: ['essentials', 'carry'],
      regex: /trash bag|trashbag|trash liner|refuse bag|refuse sack|garbage bag|rubbish bag|bin liner|bin bag/i
    },
    {
      // The purpose-made liner: named as a liner, or a compactor/Nyloflume bag.
      category: 'Backpack 🎒', subCategory: 'Pack Liner', weightType: 0,
      tags: ['essentials', 'carry'],
      regex: /pack liner|backpack liner|liner bag|nyloflume|compactor bag/i
    },
    {
      category: 'Backpack 🎒', subCategory: 'Waterproof Cover', weightType: 0,
      tags: ['essentials', 'carry'],
      regex: /pack cover|rain cover|backpack cover|waterproof cover/i
    },
    {
      // Running/waist belt bags are pack accessories (not a load-bearing
      // backpack, no capacity spec). Classify as Backpack › Other.
      category: 'Backpack 🎒', subCategory: 'Other', weightType: 0,
      tags: ['backpack', 'accessory'],
      regex: /\b(?:running belt|waist belt|waist pack|belt bag|running pouch|flipbelt)\b/i
    },
    {
      // Backpack-as-gear (docs/backpack-gear-feature.md): a real backpack
      // resolves to the dialog's dedicated 'Backpack 🎒' main category (no
      // subs) so the Backpack Specs drawer opens with the category AND the
      // name/sub heuristics agree. Narrow explicit list placed AFTER the two
      // accessory rules above and BEFORE the generic pack rule — fanny / hip /
      // chest packs, stuff sacks and 'packable' items fall through to the
      // generic rule below (Essentials, no Pack sub), so only genuine backpacks
      // get the drawer + capacity/comfort estimates.
      category: 'Backpack 🎒', subCategory: 'Pack', isBackpack: true, weightType: 0,
      tags: ['essentials', 'carry'],
      regex: /\b(backpack|daypack|rucksack|fastpack|framepack|haul pack|hiking pack|day pack|trekking pack|overnight pack)\b(?![ -]liner|able)/i
    },
    {
      category: 'Essentials 🧭', weightType: 0,
      tags: ['essentials', 'carry'],
      regex: /backpack|duffel|rucksack|daypack|stuff sack|dry bag|dry sack|fanny pack|hip pack|chest pack|shoulder pocket|pod|compression sack|haul bag/i
    },
    // Companion gear: dog/pet items file by animal, not by object shape.
    {
      category: 'Companion 🐕', subCategory: 'Dog Sleep', weightType: 0,
      tags: ['companion', 'dog'],
      regex: /\b(dogs?|pets?|puppy|puppies|canine)\b.*\b(bed|sleeping bag|sleep pad|blanket|quilt)\b|\b(dog bed|pet bed)\b/i
    },
    {
      category: 'Companion 🐕', subCategory: 'Dog Gear', weightType: 0,
      tags: ['companion', 'dog'],
      regex: /\b(dogs?|pets?|puppy|puppies|canine|k9)\b/i
    },
    {
      // Generic "bag" catch-all: avoid misclassifying ordinary bags as tents.
      // Specialized bags (sleeping/bear/dry/stuff/fanny/pack liner etc.) are
      // matched by earlier rules.
      category: 'Other 📦', weightType: 0,
      tags: [],
      regex: /\bbag\b/i
    },
    {
      // PERSONAL ELECTRONICS ARE NOT POWER. A Bluetooth headband, speaker or
      // pair of earbuds carries no headlamp and no cable, so it fell through to
      // whatever the CSV's own category happened to map to (user report
      // 2026-11-22: "HeadBand With Speaker Bluetooh … maybe this one can be
      // imported as others → electronics"). Its own sub under Other, placed
      // BEFORE the Clothing headwear rule so a smart headband is electronics
      // rather than a hat, and before the Headlamp rule so a lamp/charger still
      // files as power.
      category: 'Other 📦', subCategory: 'Electronics', weightType: 0,
      tags: ['electronics'],
      regex: /speaker|bluetooth|bluetooh|blue ?tooth|headphone|earphone|earbud|airpod|headset|soundbar|\bradio\b|mp3 player|e-?reader|kindle|power ?bank|powercore|battery pack|electric pump|air pump/i
    },
    // Clothing is split by subcategory (first match wins): Shell / Bottoms /
    // Socks / Shoes / Gloves / Accessories, with Active Layer as the base
    // catch-all for generic garments — mirrors the dialog's Clothing subs.
    {
      category: 'Clothing 🧥', subCategory: 'Shell', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      regex: /shell|rain jacket|rain shell|rain pants|poncho|windbreaker|softshell|hardshell|parka|gaiters|wind jacket/i
    },
    {
      category: 'Clothing 🧥', subCategory: 'Bottoms', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      // Underwear / briefs / boxers are worn below the waist: they are Bottoms,
      // not a top layer (user report 2026-11-23: "UL underwear" imported as
      // Active Layer).
      // "trousers" was missing entirely, so once the First Aid rule stopped
      // reading "tapered" as a roll of tape a pair of tapered trousers matched
      // NOTHING (found while fixing that leak). "pants" also fires inside
      // "underpants", which belongs here too.
      regex: /pants|shorts|tights|leggings|trousers?|underwear|underware|boxers?|briefs?|\bpant\b/i
    },
    {
      category: 'Clothing 🧥', subCategory: 'Socks', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      regex: /socks?/i
    },
    {
      // A shoe COVER is an overshoe carried over the pair you walk in — silicone
      // or rain, not footwear — so it must not satisfy the Shoes role (user
      // report 2026-11-23). Other, with no sub: the "nothing more specific" box.
      category: 'Other 📦', weightType: 0,
      tags: [],
      regex: /shoe covers?|overshoes?/i
    },
    {
      category: 'Clothing 🧥', subCategory: 'Shoes', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      regex: /shoes?|boots?|trail runner|approach shoes?|camp shoes?/i
    },
    {
      category: 'Clothing 🧥', subCategory: 'Gloves', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      regex: /gloves?|mittens?/i
    },
    {
      category: 'Clothing 🧥', subCategory: 'Head', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      // The head half of the accessory role: hats, beanies, caps. Filed under
      // Clothing › Head so the closet, the edit dialog and the pack group name
      // where the item is worn; the engine's `acc` requirement is unchanged.
      regex: /\bhats?\b|beanie|bennie|\bcaps?\b|balaclava|headband|visor|toque/i
    },
    {
      category: 'Clothing 🧥', subCategory: 'Neck', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      // Neckwear. "Neck gaiter" is read here — the shoe-cover typo it is often
      // confused with is a different garment, and the gaiters rule above is
      // scoped to footwear.
      regex: /\bbuffs?\b|neck gaiter|neck warmer|bandana|scarves?|scarfs?|snood/i
    },
    {
      category: 'Clothing 🧥', subCategory: 'Head', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      // Eyewear is HEAD: it is worn on the head beside the cap and the beanie,
      // which is the same filing GearKit's `acc` layer and the sun-gated
      // Sunglasses row use. It must not fall through to 'Other' and render the
      // pack's "Accessory · Detail" caption, and it must not sit in a general
      // accessory bucket either — that bucket is retired, and sunglasses there
      // left the optimizer's Accessories column empty while the same pair sat
      // in Head (user report 2026-11-30).
      regex: /sunglass|shades?|goggles?|eyewear|\bglasses\b/i
    },
    {
      // SHORT WORDS ARE ANCHORED. `top`, `tee` and `bra` used to fire from inside
      // longer words (a "laptop" sleeve is not a worn top, "teeth" is not a tee,
      // a "bracelet" is not a bra), which is how a garment name with no other
      // match fell through to whichever narrow rule DID contain a stray
      // substring. `long[- ]sleeve` was the gap this rule had: a "long-sleeve
      // running thumbhole" tee matched NOTHING at all, so the row was open to
      // the next rule that fired (user report 2026-12-06: "this is a long
      // sleeve t shirt, and it should be imported as such").
      category: 'Clothing 🧥', subCategory: 'Active Layer', weightType: 1, bestForTemp: 'range8_12',
      tags: ['clothing', 'insulation'],
      regex: /jacket|hoodie|fleece|puffy|shirt|baselayer|base layer|midlayer|mid layer|\bbra\b|sun hoody|vest|pullover|t-shirt|\btees?\b|jersey|singlet|\btops?\b|long[- ]?sleeves?d?|longsleeve|thumbhole/i
    },
    {
      category: 'Cook & Hydration 🍳', subCategory: 'Winter Fuel', weightType: 0,
      tags: ['nutrition', 'kitchen'],
      regex: /winter gas|isobutane|white gas|four[ -]season fuel|fuel mix/i
    },
    {
      category: 'Cook & Hydration 🍳', subCategory: 'Stove', weightType: 0,
      tags: ['nutrition', 'kitchen'],
      regex: /stove|jetboil|windmaster|pocket rocket|canister stove|igniter|lighter|windscreen|cozy|pot stand|pot lifter/i
    },
    {
      category: 'Cook & Hydration 🍳', subCategory: 'Cookware', weightType: 0,
      tags: ['nutrition', 'kitchen'],
      // Anchored like the garment rule above: unanchored `pan` matched
      // "panorama" (a map filed as Cookware) and `cook` matched any word
      // carrying it. A frying pan still matches.
      regex: /\bpot\b|\bpans?\b|kettle|\bmugs?\b|\bcups?\b|spoon|spork|cutlery|bowl|\bcook(?:ing|ware|ed|s)?\b/i
    },
    {
      category: 'Cook & Hydration 🍳', subCategory: 'Filter', weightType: 0,
      tags: ['nutrition', 'water'],
      regex: /filter|katadyn|befree|sawyer squeeze|sawyer mini|sawyer micro|quickdraw|aquatabs|purification/i
    },
    {
      category: 'Cook & Hydration 🍳', subCategory: 'Bottle', weightType: 0,
      tags: ['nutrition', 'water'],
      regex: /bottle|flask|hydration|reservoir|bladder|straw|canteen|cnoc|smartwater|water pouch|water bag/i
    },
    {
      category: 'Essentials 🧭', subCategory: 'Headlamp', weightType: 0,
      tags: ['essentials', 'power'],
      regex: /headlamp|powerbank|power bank|powercore|battery|charger|lantern|solar|flashlight|goal zero|anker|nitecore|lamp|cable|plug|action cam|gopro/i
    },
    {
      category: 'Essentials 🧭', subCategory: 'Sun Protection', weightType: 0,
      tags: ['essentials', 'safety'],
      regex: /sunscreen|lip balm/i
    },
    {
      // DENTAL AND WASH KIT IS NOT A FIRST AID KIT. Toothbrush/toothpaste/soap/
      // wipes/bidet were inside the First Aid rule, so a CSV import of a
      // toothbrush filed it under Essentials > First Aid with the med kit (user
      // report 2026-11-22: "this is imported as first aid kit … maybe we could
      // have an essentials → toothbrush care section"). They get their own
      // Other sub (moved from Essentials, user request 2026-11-26), BEFORE
      // First Aid so the earlier rule wins.
      category: 'Other 📦', subCategory: 'Hygiene', weightType: 0,
      tags: ['other', 'hygiene'],
      regex: /toothbrush|tooth paste|toothpaste|dental floss|\bfloss\b|mouthwash|mouth wash|tongue scraper|tooth powder|toothpaste tablets|soap|body wash|shampoo|deodorant|razor|comb|hairbrush|\bwipes\b|wet wipes|sanitizer|hand gel|\bbidet\b|culoclean|toilet paper|\btrowel\b|cathole|\btoilet\b|tick card|tick remover|tick twister|wag bag/i
    },
    {
      // A whistle is a safety/signal item, not medical first aid.
      category: 'Other 📦', subCategory: 'Other', weightType: 0,
      tags: ['other', 'safety'],
      regex: /\b(?:safety whistle|emergency whistle|whistle)\b/i
    },
    {
      category: 'Essentials 🧭', subCategory: 'First Aid', weightType: 0,
      tags: ['essentials', 'safety'],
      // `tape` WAS UNANCHORED, so "tapered fit" — which every running-tee blurb
      // says — filed the garment as Essentials › First Aid (user report
      // 2026-12-06: a Reebok ACTIVCHILL long-sleeve tee). A roll of tape still
      // matches; a tapered anything no longer does.
      // The compounds matter: anchoring `tape` alone stopped "Leukotape" (one
      // word, the product's actual name) from filing as First Aid at all.
      regex: /first aid|med kit|medic|bandage|bug spray|deet|picaridin|\btape\b|leukotape|kinesio ?tape|athletic tape|adhesive tape|duct tape|moleskin|\bmed\b|bear canister|bear bag|ursack|bearvault|bear vault|garcia|body glide|tenacious tape/i
    },
    {
      category: 'Essentials 🧭', subCategory: 'Poles', weightType: 0,
      tags: ['essentials', 'poles'],
      regex: /trekking poles?|hiking poles?|walking sticks?|trail poles?/i
    },
    {
      category: 'Essentials 🧭', subCategory: 'Repair', weightType: 0,
      tags: ['essentials', 'repair'],
      regex: /knife|tool|spork|multi.?tool|multitool|repair|trowel|stake|saw|shovel|plier|ice axe|crampons|microspikes|traction|umbrella|carabiner|helmet|harness|chalk/i
    },
    {
      category: 'Essentials 🧭', subCategory: 'Navigation', weightType: 0,
      tags: ['essentials', 'navigation'],
      regex: /compass|map|gps|navigation|inreach|garmin|zoleo|satellite|beacon|communicator|altimeter|watch|coros|suunto/i
    }
  ];

  // ─────────────────────────────────────────────────────────────────────
  // 2. BRAND DICTIONARY — multi-word brands first (longest match wins via
  //    array order). regex is matched anywhere in the name.
  // ─────────────────────────────────────────────────────────────────────
  var BRANDS = [
    { name: 'Hyperlite Mountain Gear', regex: /hyperlite mountain gear|hyperlite|hmg\b/i },
    { name: 'Mountain Laurel Designs', regex: /mountain laurel designs|mld\b/i },
    { name: 'Superior Wilderness Designs', regex: /superior wilderness designs|swd\b/i },
    { name: 'Enlightened Equipment', regex: /enlightened equipment/i },
    { name: 'Katabatic Gear', regex: /katabatic gear|katabatic/i },
    { name: 'Western Mountaineering', regex: /western mountaineering/i },
    { name: 'Feathered Friends', regex: /feathered friends/i },
    { name: 'The North Face', regex: /the north face|north face/i },
    { name: 'Outdoor Research', regex: /outdoor research/i },
    { name: 'Mountain Hardwear', regex: /mountain hardwear|mhw\b/i },
    { name: 'Sea to Summit', regex: /sea to summit/i },
    { name: 'Gossamer Gear', regex: /gossamer gear/i },
    { name: 'Big Agnes', regex: /big agnes/i },
    { name: 'Six Moon Designs', regex: /six moon designs/i },
    { name: 'Black Diamond', regex: /black diamond/i },
    { name: 'Granite Gear', regex: /granite gear/i },
    { name: 'Therm-a-Rest', regex: /therm-a-rest|thermarest|neoair|xtherm|xlite/i },
    { name: 'Helly Hansen', regex: /helly hansen/i },
    { name: 'Under Armour', regex: /under armour|under armor/i },
    { name: 'Jack Wolfskin', regex: /jack wolfskin/i },
    { name: 'Fjällräven', regex: /fjallraven|fjaellraven/i },
    { name: 'Haglöfs', regex: /haglofs|hagloefs/i },
    { name: 'Norrøna', regex: /norrøna|norrona|norroena/i },
    { name: 'Arc\'teryx', regex: /arc.?teryx/i },
    { name: 'Mystery Ranch', regex: /mystery ranch/i },
    { name: 'Snow Peak', regex: /snow peak/i },
    { name: 'Hydro Flask', regex: /hydro flask/i },
    { name: 'CamelBak', regex: /camelbak|camel bak/i },
    { name: 'Goal Zero', regex: /goal zero/i },
    { name: 'Jetboil', regex: /jetboil|jet boil/i },
    { name: 'Garmin', regex: /garmin|inreach/i },
    { name: 'Patagonia', regex: /patagonia/i },
    { name: 'Columbia', regex: /columbia/i },
    { name: 'Merrell', regex: /merrell/i },
    { name: 'Salomon', regex: /salomon/i },
    { name: 'Osprey', regex: /osprey/i },
    { name: 'Deuter', regex: /deuter/i },
    { name: 'Gregory', regex: /gregory/i },
    { name: 'Petzl', regex: /petzl/i },
    { name: 'MSR', regex: /\bmsr\b/i },
    { name: 'Nemo', regex: /\bnemo\b/i },
    { name: 'Hilleberg', regex: /hilleberg/i },
    { name: 'Zpacks', regex: /zpacks|z packs/i },
    { name: 'Durston', regex: /durston/i },
    { name: 'Tarptent', regex: /tarptent|tarp tent/i },
    { name: 'Smartwool', regex: /smartwool/i },
    { name: 'Darn Tough', regex: /darn tough/i },
    { name: 'Icebreaker', regex: /icebreaker|ice breaker/i },
    { name: 'Kühl', regex: /kühl|kuhl/i },
    { name: 'Prana', regex: /prana/i },
    { name: 'Lululemon', regex: /lululemon/i },
    { name: 'Carhartt', regex: /carhartt/i },
    { name: 'Salewa', regex: /salewa/i },
    { name: 'Mammut', regex: /mammut/i },
    { name: 'Vaude', regex: /vaude/i },
    { name: 'Berghaus', regex: /berghaus/i },
    { name: 'Rab', regex: /\brab\b/i },
    { name: 'Montbell', regex: /montbell|mont bell/i },
    { name: 'Soto', regex: /\bsoto\b/i },
    { name: 'Primus', regex: /primus/i },
    { name: 'Optimus', regex: /optimus/i },
    { name: 'GSI', regex: /\bgsi\b/i },
    { name: 'Nalgene', regex: /nalgene/i },
    { name: 'Platypus', regex: /platypus/i },
    { name: 'Sawyer', regex: /sawyer/i },
    { name: 'Katadyn', regex: /katadyn/i },
    { name: 'SteriPen', regex: /steripen|steri pen/i },
    { name: 'Suunto', regex: /suunto/i },
    { name: 'Coros', regex: /coros/i },
    { name: 'Casio', regex: /casio/i },
    { name: 'Anker', regex: /anker/i },
    { name: 'Nitecore', regex: /nitecore/i },
    { name: 'BioLite', regex: /biolite|bio lite/i },
    { name: 'Leki', regex: /leki/i },
    { name: 'Cotopaxi', regex: /cotopaxi/i },
    { name: 'Naturehike', regex: /naturehike|nature hike/i },
    { name: 'Decathlon', regex: /decathlon|quechua|forclaz/i },
    { name: 'ExOfficio', regex: /exofficio|ex officio/i },
    { name: 'Stanley', regex: /stanley/i },
    { name: 'Yeti', regex: /yeti/i },
    { name: 'Mizuno', regex: /mizuno/i },
    { name: 'Asics', regex: /asics/i },
    { name: 'New Balance', regex: /new balance/i },
    { name: 'Hoka', regex: /hoka/i },
    { name: 'Brooks', regex: /brooks/i },
    { name: 'Teva', regex: /teva/i },
    { name: 'Keen', regex: /keen/i },
    { name: 'Chaco', regex: /chaco/i },
    { name: 'Xero', regex: /xero/i },
    { name: 'Vivobarefoot', regex: /vivo.?barefoot/i },
    { name: 'Altra', regex: /altra/i },
    { name: 'La Sportiva', regex: /la sportiva/i },
    { name: 'Scarpa', regex: /scarpa/i },
    { name: 'Zamberlan', regex: /zamberlan/i },
    { name: 'Topo', regex: /topo/i },
    { name: 'Adidas', regex: /adidas/i },
    { name: 'Nike', regex: /nike/i },
    { name: 'Rei', regex: /\brei\b|rei co.?op/i },
    { name: 'Marmot', regex: /marmot/i },
    { name: 'Ursack', regex: /ursack/i },
    { name: 'BearVault', regex: /bearvault|bear vault/i },
    { name: 'Toaks', regex: /toaks/i },
    { name: 'Evernew', regex: /evernew/i },
    { name: 'Vargo', regex: /vargo/i },
    { name: 'CNOC', regex: /cnoc/i },
    { name: 'Hydrapak', regex: /hydrapak/i },
    { name: 'Injinji', regex: /injinji/i }
  ];

  // Words that must never be guessed as a brand (first-word heuristic).
  var BRAND_STOPWORDS = new Set([
    'a', 'an', 'the', 'my', 'new', 'best', 'cheap', 'light', 'lightweight',
    'ultralight', 'camping', 'hiking', 'backpacking', 'trekking', 'outdoor',
    'outdoors', 'something', 'totally', 'unknown', 'generic', 'random',
    'brandless', 'no', 'name', 'item', 'gear', 'equipment', 'great', 'ultra',
    'mini', 'micro', 'super', 'extra', 'small', 'medium', 'large', 'men',
    'women', 'womens', 'kids', 'unisex', 'plus', 'deluxe', 'premium', 'pro',
    'basic', 'first', 'big', 'mountain', 'river', 'lake', 'trail', 'summit',
    // Generic product descriptors that must never be guessed as a brand
    // ('Insulated Jacket' → 'Insulated', 'Down Jacket' → 'Down', …).
    'insulated', 'waterproof', 'windproof', 'breathable', 'convertible',
    'compression', 'thermal', 'fleece', 'down', 'merino', 'wool', 'nylon',
    'polyester', 'quick', 'dry', 'warm', 'soft', 'hard', 'treated',
    'adjustable', 'foldable', 'collapsible', 'stretch', 'recycled',
    'synthetic', 'canvas', 'leather', 'titanium', 'carbon', 'dcf', 'dyneema',
    'cuben', 'silnylon', 'silpoly', 'aluminum', 'stainless', 'steel', 'mesh',
    'inflatable', 'foam', 'packable', 'tactical', 'compact', 'heavyweight',
    'midweight', 'heavy', 'lite', 'nano', 'max', 'v1', 'v2', 'v3', 'nxt'
  ]);

  // ─────────────────────────────────────────────────────────────────────
  // 3. WEIGHT ESTIMATES
  //    Priority: SUB_WEIGHTS (curated grams) → GEAR_WEIGHT_ESTIMATES
  //    (canonical fixture, kg) → CATEGORY_FALLBACK_G.
  // ─────────────────────────────────────────────────────────────────────
  var SUB_WEIGHTS = [
    { regex: /t.?shirt|\btee\b/i,            grams: 150 },
    { regex: /base.?layer|thermal top|thermal shirt/i, grams: 180 },
    { regex: /sock/i,                        grams: 50 },
    { regex: /glove/i,                       grams: 70 },
    { regex: /beanie|\bhat\b|neck gaiter|buff/i, grams: 60 },
    { regex: /merino/i,                      grams: 150 },
    { regex: /neoair|xlite|xtherm|tensor|inflatable pad|air pad/i, grams: 450 },
    { regex: /sleeping bag|mummy|\bquilt\b/i, grams: 850 },
    { regex: /down jacket|puffy|down parka|down hoody/i, grams: 400 },
    { regex: /fleece/i,                      grams: 300 },
    { regex: /rain jacket|hardshell|hard shell/i, grams: 350 },
    { regex: /softshell|soft shell/i,        grams: 450 },
    { regex: /hiking pant|\bpants?\b/i,      grams: 380 },
    { regex: /headlamp/i,                    grams: 80 },
    { regex: /powerbank|power bank|powercore|battery pack/i, grams: 250 },
    { regex: /trekking pole|hiking pole|walking stick/i, grams: 250 },
    { regex: /trowel/i,                      grams: 20 },
    { regex: /bear canister|bearvault|garcia/i, grams: 900 },
    { regex: /ursack/i,                      grams: 220 },
    { regex: /wind jacket|windbreaker/i,     grams: 100 },
    { regex: /sun hoody/i,                   grams: 180 },
    { regex: /umbrella/i,                    grams: 190 },
    { regex: /microspikes|crampons/i,        grams: 330 }
  ];

  var CATEGORY_FALLBACK_G = {
    'Sleep 🛌': 500,
    'Shelter ⛺': 500, // was folded into Sleep's 500 before the Shelter split
    'Clothing 🧥': 200,
    'Cook & Hydration 🍳': 250, // renamed from 'Nutrition 🍳'
    'Essentials 🧭': 150,
    'Companion 🐕': 150,
    'Other 📦': 200
  };

  // Words stripped from the Google search query (colors, sizes, filler).
  var SEARCH_NOISE = new Set([
    'blue', 'black', 'red', 'green', 'grey', 'gray', 'white', 'orange',
    'yellow', 'purple', 'brown', 'navy', 'teal', 'pink', 'olive', 'tan',
    'small', 'medium', 'large', 'xs', 'xl', 'xxl', 'xxxl', 's', 'm', 'l',
    'men', 'men\'s', 'women', 'women\'s', 'womens', 'unisex', 'kids',
    'new', 'with', 'and', 'the', 'a', 'an', 'for', 'of', 'plus', 'v1', 'v2', 'v3', 'nxt'
  ]);

  // ─────────────────────────────────────────────────────────────────────
  // Fixture bridge: window.GEAR_WEIGHT_ESTIMATES is inlined by the build
  // (server/build-legacy-pipeline.js → inlineGearWeightEstimatesConfig) as
  // { "<Category label>": { "<item key>": { weight: kg, icon } } }.
  // Flattened lazily; missing fixture degrades to the fallback table.
  // ─────────────────────────────────────────────────────────────────────
  var _flatFixture = null;

  function _fixtureEntries() {
    if (_flatFixture) return _flatFixture;
    _flatFixture = [];
    try {
      var raw = (typeof window !== 'undefined') ? (window.GEAR_WEIGHT_ESTIMATES || null) : null;
      if (raw && typeof raw === 'object') {
        Object.keys(raw).forEach(function (categoryLabel) {
          var bucket = raw[categoryLabel];
          if (!bucket || typeof bucket !== 'object' || categoryLabel === '_meta') return;
          Object.keys(bucket).forEach(function (key) {
            var entry = bucket[key];
            if (entry && typeof entry === 'object' && typeof entry.weight === 'number') {
              _flatFixture.push({ key: String(key).toLowerCase(), weightKg: entry.weight });
            }
          });
        });
      }
    } catch (_) { /* fixture optional — fall back to tables */ }
    return _flatFixture;
  }

  /** Most specific fixture match: tokens of the name present in the key
   *  (exact token hit scores 100, substring 10), tie-break by key length. */
  function _fixtureWeightGrams(name) {
    var entries = _fixtureEntries();
    if (!entries.length) return 0;
    var tokens = String(name).toLowerCase().split(/[^a-z0-9]+/).filter(function (t) { return t.length > 1; });
    if (!tokens.length) return 0;
    var best = null, bestScore = 0;
    entries.forEach(function (e) {
      var hits = 0;
      tokens.forEach(function (t) {
        if (e.key === t) hits += 100;
        else if (e.key.indexOf(t) !== -1) hits += 10;
      });
      if (hits > 0) {
        var score = hits * 1000 + e.key.length; // longer key breaks ties
        if (score > bestScore) { bestScore = score; best = e; }
      }
    });
    if (!best) return 0;
    return Math.round((best.weightKg * 1000) / 5) * 5;
  }

  function _weightGrams(name, category) {
    var i;
    for (i = 0; i < SUB_WEIGHTS.length; i++) {
      if (SUB_WEIGHTS[i].regex.test(name)) return SUB_WEIGHTS[i].grams;
    }
    var fromFixture = _fixtureWeightGrams(name);
    if (fromFixture > 0) return fromFixture;
    return CATEGORY_FALLBACK_G[category] || 0;
  }

  // ── Backpack capacity + comfort-weight estimation (Auto-Fill) ─────────
  // Capacity parses an explicit liter marker FIRST ('20L', '20 l', '20
  // litre'); without one, the first bare integer in a plausible pack range
  // (5–120 L — Osprey Exos 58, Atmos 65, Daylite 13) is used, so the
  // flagship "20L backpack osprey" AND the common "Osprey Exos 58" both
  // land. Out-of-range numbers (e.g. Hyperlite's cubic-inch model codes
  // like 2400) are ignored, as are non-backpack items (only called for
  // isBackpack).
  function _detectCapacityL(name) {
    var m = String(name || '').match(/(\d+(?:\.\d+)?)\s*(?:l|liters?|litres?|lt|ltrs?)\b/i);
    if (m) {
      var v = parseFloat(m[1]);
      if (v >= 1 && v <= 200) return Math.round(v);
    }
    var bare = String(name || '').match(/(\d+)/);
    if (bare) {
      var b = parseInt(bare[1], 10);
      if (b >= 5 && b <= 120) return b;
    }
    return null;
  }

  // Pack shell weight scales with size: ~22 g per liter + a 250 g base
  // (a 20 L daypack ≈ 0.7 kg, a 60 L multi-day pack ≈ 1.6 kg, an 80 L
  // hauler ≈ 2.0 kg) — only used when the curated sub-type/fixture tables
  // have nothing (they never do for a sized pack). No capacity hint → the
  // median 1500 g so the Auto-Fill weight chip is never 0.
  function _backpackWeightGrams(capacityL) {
    if (capacityL != null) return Math.round(capacityL * 22 + 250);
    return 1500;
  }

  // Comfort load scales with pack size: ~0.25 kg per liter, clamped to the
  // dialog's 2–20 kg Fine-Tune range (20 L ≈ 5 kg, 40 L ≈ 10 kg, 60 L ≈
  // 15 kg, 80 L ≈ 20 kg). The zone line derives ultralight (half) +
  // overweight (above) from this on the fly — the dialog never needs the
  // values precomputed.
  function _backpackComfortG(capacityL) {
    var kg = capacityL != null ? capacityL * 0.25 : 12;
    kg = Math.max(2, Math.min(20, Math.round(kg)));
    return kg * 1000;
  }

  // ─────────────────────────────────────────────────────────────────────
  // 4. BRAND DETECTION — dictionary first, then a first-word heuristic.
  // ─────────────────────────────────────────────────────────────────────
  function _detectBrand(name) {
    var i;
    for (i = 0; i < BRANDS.length; i++) {
      if (BRANDS[i].regex.test(name)) return BRANDS[i].name;
    }
    // Heuristic: the first real word of a gear name is usually the brand.
    var first = String(name).trim().split(/\s+/)[0] || '';
    var token = first.toLowerCase().replace(/[^a-z0-9']/g, '');
    if (token.length >= 3 && !BRAND_STOPWORDS.has(token) && /^[a-z][a-z0-9']*$/.test(token)) {
      return token.charAt(0).toUpperCase() + token.slice(1);
    }
    return null;
  }

  // ─────────────────────────────────────────────────────────────────────
  // 5. SEARCH QUERY + PRODUCT LINK.
  //    `query` is the cleaned, URL-encoded search term the dialog hands to
  //    the server-owned image adapter (which returns the ACTUAL first
  //    match's direct image URL — the client never invents a Google Images
  //    SEARCH link for the photo anymore). `productUrl` stays a Google web
  //    search — always https + fully URL-encoded, no user data ever lands
  //    raw in a URL string.
  // ─────────────────────────────────────────────────────────────────────
  function _searchQuery(name) {
    var tokens = String(name).toLowerCase().split(/[^a-z0-9']+/i)
      .filter(function (t) { return t.length > 0 && !SEARCH_NOISE.has(t); });
    var seen = {}, out = [];
    tokens.forEach(function (t) {
      if (!seen[t]) { seen[t] = true; out.push(t); }
    });
    return encodeURIComponent(out.slice(0, 5).join(' '));
  }

  function _productUrl(name) {
    return 'https://www.google.com/search?q=' + _searchQuery(name);
  }

  // ─────────────────────────────────────────────────────────────────────
  // 5b. BEST-FOR TEMPERATURE & ACTIVITY AUTO-INFERENCE
  // ─────────────────────────────────────────────────────────────────────
  function _detectBestForTemp(name, category, defaultTemp) {
    var lower = String(name || '').toLowerCase();
    // Sub-zero / Deep cold items (<0°C / 0–2°C)
    if (/down jacket|puffy|parka|heavy insulation|winter sleeping bag|sub.?zero|0°f|-18°c|belay|balaclava|insulated pants|mittens|expedition/i.test(lower)) {
      return 'range_lt0;range0_2';
    }
    // Cold / Chilly active midlayers & base (2–12°C)
    if (/grid fleece|fleece|merino|thermal|midlayer|sweater|waterproof (?:shoes|boots)|long sleeve|leggings|tights/i.test(lower)) {
      return 'range2_5;range5_8;range8_12';
    }
    // Warm / Hot / UV / Sun items (12°C+)
    if (/sun hoodie|sun hoody|t.?shirt|\btee\b|singlet|shorts|sandals|sun cap|sun hat|rash guard|cooling|sleeveless/i.test(lower)) {
      return 'range12_15;range15_18;range_gt18';
    }
    // Multi-season weather shells / pants (2–15°C)
    if (/windbreaker|windshirt|rain jacket|hardshell|softshell|poncho|trekking pants|rain pants/i.test(lower)) {
      return 'range2_5;range5_8;range8_12;range12_15';
    }
    // 3-season sleeping bags & pads (0–12°C)
    if (/sleeping bag|3.?season|30°f|0°c|neoair|pad|mat|quilt/i.test(lower)) {
      return 'range0_2;range2_5;range5_8;range8_12';
    }
    return defaultTemp || 'any';
  }

  function _detectBestForActivity(name, category) {
    var lower = String(name || '').toLowerCase();
    if (/cycling|jersey|padded shorts|bib shorts|bike|bikepacking/i.test(lower)) {
      return 'cycling';
    }
    if (/running|trail runner|trail running|runners|fastpack|running shorts|running shirt/i.test(lower)) {
      return 'running;hiking;walk';
    }
    if (/hiking|trekking|hike|backpack|daypack|trekking pole|walking stick|boots/i.test(lower)) {
      return 'hiking;walk';
    }
    if (/climbing|chalk|carabiner|crampons|ice axe|harness|helmet/i.test(lower)) {
      return 'climbing;hiking';
    }
    return 'any';
  }

  // ─────────────────────────────────────────────────────────────────────
  // 5b-ii. EXPLICIT SIGNALS IN THE ITEM'S OWN WORDS.
  //
  // A CSV row usually carries the manufacturer's own comfort rating
  // ('Comfort zone: 11º to 6º', 'Comfort in temp. from 5°C to -5°C',
  // '[<3º]', '[>10º]') and its intended use in the name ('Running shirt',
  // 'Bikepacking jersey'). That is stronger evidence than a name heuristic,
  // so it wins when present.
  //
  // The band keys below are the picker vocabulary (GearKit.TEMPS /
  // src/utils/Config.mjs UNIFIED_TEMP_RANGES). The canonical table lives in
  // js/gear-temp-bands.mjs, but this classic include cannot import it, so the
  // floors mirror GearKit.bandForTemp EXACTLY: 19°C is the 18–20 window and
  // 20°C is the FIRST degree of the >20 band.
  //
  // It used to fold 18–20 into gt18 ("no picker offers a separate pill"),
  // which made every reading from 18°C up claim the hot band: a glove rated
  // "2–20°C" was imported with a >20°C chip it had never earned, and 19°C was
  // stored as >20°C (user report 2026-11-23: ">20°C gloves???!").
  // ─────────────────────────────────────────────────────────────────────
  var TEMP_BAND_FLOORS = [
    { key: "lt0", min: null, max: -4, maxExclusive: true },
    { key: "range0_2", min: -4, max: 1, maxExclusive: true },
    { key: "range2_5", min: 1, max: 5, maxExclusive: true },
    { key: "range5_8", min: 5, max: 9, maxExclusive: true },
    { key: "range8_12", min: 9, max: 13, maxExclusive: true },
    { key: "range12_15", min: 13, max: 17, maxExclusive: true },
    { key: "range15_18", min: 17, max: 21, maxExclusive: true },
    { key: "gt18", min: 21, max: null, maxExclusive: true }
  ];

  function _bandKeyFor(t) {
    for (var i = 0; i < TEMP_BAND_FLOORS.length; i++) {
      var b = TEMP_BAND_FLOORS[i];
      var lo = b.min == null ? -Infinity : b.min;
      var hi = b.max == null ? Infinity : b.max;
      if (t >= lo && t < hi) return b.key;
    }
    return 'any';
  }

  // Every band a [lo, hi] window touches — an item rated 6–11°C is usable in
  // the 5–8 and 8–12 bands, and saying so keeps it in both columns.
  function _bandsSpanned(lo, hi) {
    var a = Math.min(lo, hi);
    var b = Math.max(lo, hi);
    var keys = [];
    for (var i = 0; i < TEMP_BAND_FLOORS.length; i++) {
      var band = TEMP_BAND_FLOORS[i];
      var bLo = band.min == null ? -Infinity : band.min;
      var bHi = band.max == null ? Infinity : band.max;
      if (a === b) {
        if (a >= bLo && a < bHi) keys.push(band.key);
      } else if (bLo < b && bHi > a) {
        keys.push(band.key);
      }
    }
    return keys.length ? keys.join(';') : null;
  }

  function _toCelsius(value, unit) {
    var n = parseFloat(String(value).replace(',', '.'));
    if (!isFinite(n)) return null;
    var u = String(unit || '').toLowerCase();
    if (u === 'f') n = (n - 32) * 5 / 9;
    return Math.round(n * 10) / 10;
  }

  var _DEG = '(?:°|º|℃|ᵒ|degrees?|deg\\.?)';
  var _NUM = '(-?\\d+(?:[.,]\\d+)?)';

  /**
   * The temperature bands named by an item's own text, or null when the text
   * carries no explicit temperature. A range is read in either order ("11º to
   * 6º" and "5°C to -5°C" describe the same kind of window), a limit is read
   * as a band span ("<3º" → every band colder than 3), and a lone reading
   * maps to the band containing it.
   */
  // A stated temperature has to BE a temperature. A number outside this window
  // is a model number, a capacity or a price that happened to sit beside a
  // degree sign — and treating one as a reading is how this import went wrong
  // (user report 2026-11-23: "why this was imported as from 5 degres to 20
  // degrees?"). The name "… Puff MT100 -5º" was read by the RANGE rule as
  // "100 to 5 °C" — the minus sign of the real rating doubled as a range
  // separator, and "MT100" supplied the other end — so every band between 5
  // and 20 came out of a model number glued to a minus sign.
  //
  // The window is generous on purpose: gear is rated down to about -40 °C and
  // up to about 50 °C, and anything outside -60…60 is not a comfort rating.
  // A rejected endpoint falls through to the next rule, which then reads the
  // number that actually carries the degree sign (-5º → the <0 °C band).
  var TEMP_PLAUSIBLE_MIN = -60;
  var TEMP_PLAUSIBLE_MAX = 60;
  function _plausibleC(t) {
    return t != null && isFinite(t) && t >= TEMP_PLAUSIBLE_MIN && t <= TEMP_PLAUSIBLE_MAX;
  }

  function _tempHintBands(text) {
    var s = String(text || '');
    if (!s) return null;
    var m;

    // 1. A comfort range — the strongest signal, so it is tried first. Only
    // the SECOND number must carry the unit: "2–20°C" (unit stated once, the
    // way sheets write it) is a range, not the lone reading 20. It used to
    // fall through to rule 3 and become >20°C (user report: gloves rated
    // 2–20°C arrived as ">20°C gloves").
    m = new RegExp(_NUM + '\\s*(?:' + _DEG + ')?\\s*([cCfF]?)\\s*(?:to|until|through|till|and|[-–—~])\\s*'
      + _NUM + '\\s*' + _DEG + '\\s*([cCfF]?)', 'i').exec(s);
    if (m) {
      var lo = _toCelsius(m[1], m[2]);
      var hi = _toCelsius(m[3], m[4]);
      if (_plausibleC(lo) && _plausibleC(hi)) {
        var span = _bandsSpanned(lo, hi);
        if (span) return span;
      }
    }

    // 2. A one-sided rating: '[<3º]' is usable below 3, '[>10º]' above 10.
    m = new RegExp('(?:<|≤|below|under|less than)\\s*' + _NUM + '\\s*' + _DEG + '\\s*([cCfF]?)', 'i').exec(s);
    if (m) {
      var below = _toCelsius(m[1], m[2]);
      if (_plausibleC(below)) return _bandsSpanned(TEMP_PLAUSIBLE_MIN, below);
    }
    m = new RegExp('(?:>|≥|above|over|more than|from)\\s*' + _NUM + '\\s*' + _DEG + '\\s*([cCfF]?)', 'i').exec(s);
    if (m) {
      var above = _toCelsius(m[1], m[2]);
      if (_plausibleC(above)) return _bandsSpanned(above, TEMP_PLAUSIBLE_MAX);
    }

    // 3. A single rated temperature ('rated to 0°C', 'comfort 5°C').
    m = new RegExp(_NUM + '\\s*' + _DEG + '\\s*([cCfF]?)', 'i').exec(s);
    if (m) {
      var only = _toCelsius(m[1], m[2]);
      if (_plausibleC(only)) return _bandKeyFor(only);
    }
    return null;
  }

  // Activity words in the item's own name/description. Only ids the rest of
  // the app knows (GearKit's activity vocabulary) are emitted, so an import
  // never stores a token the pickers cannot render.
  var ACTIVITY_SIGNALS = [
    { id: 'running',  re: /\b(?:running|trail run(?:ning)?|jog(?:ging)?)\b/i },
    { id: 'cycling',  re: /\b(?:cycling|bikepack(?:ing)?|bike|biking|jersey|bib shorts)\b/i },
    { id: 'hiking',   re: /\b(?:hiking|hike|trekking|trek|backpacking|fastpack(?:ing)?|thru[- ]?hike)\b/i },
    { id: 'walk',     re: /\b(?:walking|walk|commut(?:e|ing)|everyday|casual)\b/i }
    // 'camping' and 'climbing' were emitted here and are NOT canonical: the
    // app's vocabulary is walk / hiking / cycling / running (GearKit), so an
    // import that invented a fifth chip produced an activity no picker,
    // filter, colour or plan could render (user report).
  ];

  function _activityHintIds(text) {
    var s = String(text || '');
    if (!s) return null;
    var ids = [];
    for (var i = 0; i < ACTIVITY_SIGNALS.length; i++) {
      if (ACTIVITY_SIGNALS[i].re.test(s) && ids.indexOf(ACTIVITY_SIGNALS[i].id) === -1) {
        ids.push(ACTIVITY_SIGNALS[i].id);
      }
    }
    return ids.length ? ids.join(';') : null;
  }

  // ─────────────────────────────────────────────────────────────────────
  // 5b-iii. WEIGHT TYPE & WATERPROOFING FROM THE ITEM'S OWN WORDS.
  //
  // A row's description states what the number means — 'worn weight',
  // 'carried in the pack', 'consumable' — and whether the item is actually
  // waterproof. The category rule supplies the default (clothing is worn,
  // sleep is carried); an explicit statement replaces it. Waterproofing is a
  // TAG in this app (the gear dialog and the seeded pack kit both carry a
  // 'waterproof' tag), so detection adds that tag rather than a second field.
  // ─────────────────────────────────────────────────────────────────────
  function _detectWeightType(text) {
    var s = String(text || '');
    if (/\b(consumables?|consumed|counts as consumable)\b/i.test(s)) return 2;
    if (/\b(worn|wearing|counts as worn|worn weight)\b/i.test(s)) return 1;
    if (/\b(carried|carrying|carry weight|base weight|counts as carry)\b/i.test(s)) return 0;
    return null; // no expressed intent — the category default answers
  }

  function _detectWaterproof(text) {
    return /\b(water[- ]?proof|rainproof|impermeable|gore[- ]?tex|gtx|hardshell|taped seams?)\b/i
      .test(String(text || ''));
  }

  // Extra descriptive tags extracted from the name (colors, form/features).
  // Kept small and explicit to avoid noisy false positives.
  function _detectExtraTags(text) {
    var s = String(text || '').toLowerCase();
    var out = [];
    function add(tag) { if (tag && out.indexOf(tag) === -1) out.push(tag); }
    if (/\b(foldable|packable|collapsible)\b/i.test(s)) add('foldable');
    if (/\bsleeveless\b/i.test(s)) add('sleeveless');
    var colorRe = /\b(black|white|blue|red|green|yellow|orange|purple|pink|grey|gray|brown|beige|tan|navy|olive|teal|cyan|maroon|silver|gold)\b/i;
    var m = s.match(new RegExp(colorRe.source, 'ig'));
    if (m) {
      for (var i = 0; i < m.length; i++) add(String(m[i]).toLowerCase());
    }
    return out;
  }

  // Hint ids first, then the broader name-rule answer; 'any' only when
  // neither said anything.
  function _mergeActivities(primary, secondary) {
    var out = [];
    function add(value) {
      String(value || '').split(';').forEach(function (token) {
        var t = token.trim();
        if (t && t !== 'any' && out.indexOf(t) === -1) out.push(t);
      });
    }
    add(primary);
    add(secondary);
    return out.length ? out.join(';') : 'any';
  }

  // ─────────────────────────────────────────────────────────────────────
  // 6. PUBLIC API
  // ─────────────────────────────────────────────────────────────────────
  function detect(input) {
    var name = String(input || '').trim();
    if (!name) return null;

    var rule = null;
    for (var i = 0; i < CATEGORY_RULES.length; i++) {
      if (CATEGORY_RULES[i].regex.test(name)) { rule = CATEGORY_RULES[i]; break; }
    }

    var category = rule ? rule.category : '';
    // Backpack-as-gear: the narrow rule carries an explicit isBackpack flag
    // (the legacy 'Pack' sub check is kept for older rule shapes). Only
    // genuine backpacks get the drawer + capacity/comfort estimates.
    var isBackpack = !!(rule && (rule.isBackpack === true || rule.subCategory === 'Pack'));
    // Capacity + comfort are backpack-only extras: parsed from the name
    // ('20L backpack', 'Osprey Exos 58') and derived from it when absent.
    var capacityL = isBackpack ? _detectCapacityL(name) : null;
    var grams = category ? _weightGrams(name, category) : 0;
    if (isBackpack && grams === 0) {
      // Sized packs never match the sub-type/fallback tables — the
      // capacity-driven estimate replaces the (non-existent) Essentials
      // fallback so the Auto-Fill weight chip is meaningful.
      grams = _backpackWeightGrams(capacityL);
    }
    var comfortWeightG = isBackpack ? _backpackComfortG(capacityL) : undefined;
    var brand = _detectBrand(name);
    // Explicit evidence in the row's own words beats the name heuristics: a
    // stated comfort range or a stated activity is what the item is for.
    var tempHint = _tempHintBands(name);
    var bestTemp = tempHint || (category ? _detectBestForTemp(name, category, rule && rule.bestForTemp) : 'any');
    var actHint = _activityHintIds(name);
    var bestAct = _mergeActivities(actHint, category ? _detectBestForActivity(name, category) : '');
    // Expressed intent beats the category default; a description that says
    // "carried in the pack" is telling us the layer is spare, not worn.
    var statedWeightType = _detectWeightType(name);
    var weightType = statedWeightType != null ? statedWeightType : (rule ? rule.weightType : 0);
    var waterproof = _detectWaterproof(name);
    var tags = rule ? rule.tags.slice() : [];
    if (waterproof && tags.indexOf('waterproof') === -1) tags.push('waterproof');
    var extraTags = _detectExtraTags(name);
    for (var eti = 0; eti < extraTags.length; eti++) {
      if (tags.indexOf(extraTags[eti]) === -1) tags.push(extraTags[eti]);
    }

    return {
      name: name,
      brand: brand,
      category: category,
      subCategory: rule && rule.subCategory ? rule.subCategory : '',
      isBackpack: isBackpack,
      // Backpack Specs extras (Auto-Fill): capacity (L) parsed from the
      // name; comfort weight in GRAMS — the API boundary the dialog + pack
      // advisory read. Undefined for non-backpacks.
      capacityL: capacityL,
      comfortWeightG: comfortWeightG,
      weightType: weightType,
      bestForTemp: bestTemp,
      bestForActivity: bestAct,
      waterproof: waterproof,
      tags: tags,
      weightEstimateGrams: grams,
      weightLabel: grams ? '~' + grams + ' g' : '',
      // No client-side photo URL: the dialog resolves the ACTUAL first
      // match via the server-owned image adapter using `query` (a Google
      // Images SEARCH page is not an image and is never stored).
      photoUrl: '',
      productUrl: _productUrl(name),
      query: _searchQuery(name)
    };
  }

  /**
   * Detect an IMPORT ROW: the item's NAME decides what the thing IS, and the
   * wider row text only adds the hints a name cannot carry.
   *
   * `detect()` reads ONE string, and the importers hand it name + description +
   * brand + the file's own category label joined together — so a single keyword
   * anywhere in a product description decided the whole row. A "Tick card"
   * whose description said "... backpack ..." imported as Backpack › Pack, with
   * a derived 12 kg comfort weight, when its OWN name has an explicit rule
   * (Other › Hygiene) (user report 2026-12-06: "this was imported as a
   * backpack->pack. which is not correct. this is more like a Other").
   *
   * The identity fields — category, subcategory, backpack flag, capacity,
   * comfort weight, weight estimate, product link — come from the NAME whenever
   * the name answers. The temperature/activity/tag hints keep reading the
   * widest text, because a stated "0–5 °C" or "trail running" only ever lives
   * in the description and is evidence the name cannot carry.
   */
  function detectItem(name, contextText) {
    var own = detect(name);
    var text = String(contextText == null ? '' : contextText).trim();
    var wide = (text && text !== String(name == null ? '' : name).trim()) ? detect(text) : null;
    if (!own) return wide;
    if (!wide || !own.category) return wide || own;
    // A DESCRIPTION MAY REFINE THE NAME, NOT REFILE IT. When the row's text
    // lands in the SAME category as its name, the text is the better answer: a
    // "jacket" described as 3-layer is a Shell rather than an Active Layer, and
    // a stated waterproof construction is the row's tag. Only a DISAGREEMENT
    // ("Tick card" named Other, described as a backpack) is the keyword leak
    // this function exists to stop.
    if (String(wide.category || '') === String(own.category || '')) return wide;
    var out = {};
    var key;
    for (key in wide) { if (Object.prototype.hasOwnProperty.call(wide, key)) out[key] = wide[key]; }
    for (key in own) { if (Object.prototype.hasOwnProperty.call(own, key)) out[key] = own[key]; }
    // The wider text's tags belong to the category the name just overruled (a
    // "backpack" mention brought `essentials` + `carry` onto a Tick card), so
    // they are NOT carried over. What a description can still add is a fact the
    // name omits and the detector derives from the row's own words.
    var tags = own.tags ? own.tags.slice() : [];
    if (wide.waterproof === true && tags.indexOf('waterproof') === -1) tags.push('waterproof');
    out.tags = tags;
    return out;
  }

  /**
   * REPAIR A ROW A DESCRIPTION KEYWORD REFILED.
   *
   * The importer used to classify on name + description + brand joined together,
   * so ONE word anywhere in a product blurb decided the row and the stored copy
   * kept that answer. Four reports, all the same shape (2026-12-06): a "Tick
   * card" and a Kiprun trail running T-SHIRT as Backpack › Pack ("this was
   * imported as a backpack, which is not correct. it is a shirt"), a titanium
   * trowel as a pack (its notes said "backpacking"), and a pair of ASICS running
   * tights as Shelter › Stakes because the notes mentioned "an elastic belt with
   * a cord".
   *
   * The rule is the DIAGNOSIS, not a list of categories: a row is refiled when
   *   • its NAME, read on its own, classes into a canonical category that is not
   *     the stored one; and
   *   • the stored category is exactly what the row's NAME + NOTES reproduce —
   *     i.e. the description is what filed it. Without notes, the one case that
   *     still proves itself is a row filed Backpack › Pack, where nothing but a
   *     pack belongs and the name is the only possible evidence.
   * A name the classifier cannot place at all never moves, and neither does a
   * row whose notes agree with its name (that is the user's own filing).
   *
   * The backpack-only facts (isBackpack / capacity / comfort weight) were
   * derived from the category that is leaving, so they leave with it. Mutates in
   * place and returns true only when something actually moved, so both callers
   * (the closet store's read and the one-pass boot heal) stay idempotent and
   * dirty-detecting.
   *
   * @param {Array<object>} items  gear rows (mutated in place)
   * @returns {boolean} true when at least one row was refiled
   */
  // THE WORDS THE OLD RULES FIRED ON that no longer do, kept ONLY so the
  // repair can still recognise the rows they wrote. A row stored in one of
  // these categories whose notes contain the word was filed by that word —
  // the tights case ("an elastic belt with a cord" → Shelter › Stakes) after
  // `\bcords?\b` and `\bclips?\b` were removed from the Stakes rule, and the
  // backpack cases where a garment's blurb mentioned a pack.
  var LEGACY_LEAK_WORDS = [
    { category: 'Shelter', regex: /\bcords?\b|\bclips?\b/i },
    { category: 'Backpack', regex: /\bbackpacks?\b|\bbackpacking\b/i },
    // `tape` fired from inside "tapered" / "taped" / "taper" and filed the row
    // First Aid; `pan` fired from inside "panorama" and filed it Cookware.
    { category: 'Essentials', regex: /\btape[ds]?[a-z]*\b/i },
    { category: 'Cook & Hydration', regex: /\bpan[a-z]+\b/i }
  ];

  function repairTextRefiledRows(items) {
    if (!Array.isArray(items) || !items.length) return false;
    var tax = null;
    try { tax = (typeof window !== 'undefined' && window.GearTaxonomy) ? window.GearTaxonomy : null; } catch (_) { tax = null; }
    // Categories are stored decorated ('Shelter ⛺', 'Backpack 🎒') and the
    // taxonomy may or may not be loaded, so compare the words, not the emoji.
    var catKey = function (v) {
      return String(v == null ? '' : v).replace(/[^A-Za-z& ]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    };
    var sameCat = function (a, b) {
      if (catKey(a) === catKey(b)) return true;
      try {
        if (tax && typeof tax.normalizeCategory === 'function') {
          return catKey(tax.normalizeCategory(a)) === catKey(tax.normalizeCategory(b));
        }
      } catch (_) { /* the raw comparison stands */ }
      return false;
    };
    /* A PACK'S ACCESSORY STORED AS THE PACK ITSELF. The backpack rule used to
     * run before the liner / cover rules, so a product that NAMED the pack it
     * belongs to — "Backpack Naturehike - Rain Cover" — filed as Backpack › Pack
     * and inherited the backpack-only facts (isBackpack, a comfort load). The
     * rule order is fixed above; this is the stored rows that order already
     * wrote (user report 2026-12-10: "it shows that it is in the PACK subcategory
     * but it is not true; it is in the pack liner subcategory").
     *
     * Narrow on purpose, because a sub is the reader's filing: only the generic
     * 'Pack' sub, only the two accessory subs the misfiled rule claimed, and only
     * when the NAME alone classes there. A row filed as anything else — including
     * a cover someone deliberately put under Pack › Other — never moves. */
    var refilePackAccessorySub = function (item, answer) {
      if (!/^backpack/i.test(catKey(item.category))) return false;
      var sub = String(item.subcategory == null ? '' : item.subcategory);
      var tail = (sub.indexOf('>') !== -1) ? sub.split('>').pop().trim() : sub.trim();
      if (!/^pack$/i.test(tail)) return false;
      var want = String(answer.subCategory || '').trim();
      if (!/^(pack liner|waterproof cover)$/i.test(want)) return false;
      var prefix = sub.indexOf('>') !== -1 ? sub.slice(0, sub.indexOf('>')) : String(item.category || answer.category);
      item.subcategory = prefix + '>' + want;
      // The backpack-only facts came from the filing that is leaving.
      try { delete item.isBackpack; } catch (_) { item.isBackpack = false; }
      try { delete item.capacityL; } catch (_) { /* noop */ }
      try { delete item.comfortWeightG; } catch (_) { /* noop */ }
      return true;
    };
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!item || !item.name) continue;
      // A DEVICE'S MOUNT IS NOT THE PACK (user report 2026-12-10: a "Backpack
      // Camera Holder Clip", filed Other > Electronics, was listed as the
      // trip's PACK). The flag is DERIVED from the name by the edit dialog, so
      // the word 'backpack' wrote `isBackpack: true` onto a 70 g clip and the
      // row kept answering the carry role after it was filed elsewhere. The
      // category was already correct, which is why the refile below never ran:
      // the stale flag has to be cleared on its own. `isDeviceAccessoryName`
      // is the taxonomy's ONE predicate for this shape.
      if (item.isBackpack === true) {
        var mountName = String(item.name || '');
        var isMount = false;
        try {
          isMount = !!(tax && typeof tax.isDeviceAccessoryName === 'function'
            && tax.isDeviceAccessoryName(mountName));
        } catch (_) { isMount = false; }
        if (isMount) {
          try { delete item.isBackpack; } catch (_) { item.isBackpack = false; }
          try { delete item.capacityL; } catch (_) { /* noop */ }
          try { delete item.comfortWeightG; } catch (_) { /* noop */ }
          changed = true;
        }
      }
      var stored = String(item.category == null ? '' : item.category);
      if (!stored) continue;
      // WHAT THE NAME SAYS, on its own.
      var answer = null;
      try { answer = detect(String(item.name)); } catch (_) { answer = null; }
      if (!answer || !answer.category) continue;
      if (sameCat(answer.category, stored)) {
        if (refilePackAccessorySub(item, answer)) changed = true;
        continue;
      }
      // DID THE DESCRIPTION FILE IT?
      var notes = String(item.notes || item.description || item.desc || '').trim();
      // A SLEEP GARMENT FILED AS DAYWEAR needs no further proof (user report
      // 2026-12-10: "missing sleep bottoms"). The rows this heal exists for were
      // written by a rule that put 'leggings'/'shorts'/'tee' before the word
      // Sleep, and there is no daywear reading of "Thermal Sleep Leggings" to
      // preserve — so the name alone is the evidence, exactly as the pack rule
      // above treats its own misfilings. Narrow: the name must carry the WORD
      // sleep and the answer must be Sleep.
      var sleepWear = /\bsleep(?:ing)?\b/i.test(String(item.name))
        && /^sleep/i.test(catKey(answer.category))
        // The CLOTHING halves only: a bag/pad/accessory misfiling keeps the
        // conservative notes rule (a liner filed under Stakes is not part of
        // this report, and the reader's own filing still deserves its proof).
        && /^(bottoms?|top)$/i.test(String(answer.subCategory || ''));
      // A PACK'S WATERPROOFING STORED OUTSIDE THE PACK needs no further proof
      // either, and for the same reason: the generic `backpack|duffel|… →
      // Essentials` rule is what wrote these rows, and there is no Essentials
      // reading of "Backpackack Liner (Trash bag)" to preserve. Narrow twice —
      // the NAME is pack kit (liner / refuse bag / pack cover) AND the answer is
      // the Backpack category — so a row filed elsewhere for its own reasons
      // (an unopened liner someone keeps with the first aid kit) is still the
      // reader's filing and never moves.
      var packWaterproofing = /pack liner|backpack liner|liner bag|trash bag|trashbag|refuse bag|refuse sack|garbage bag|rubbish bag|bin liner|bin bag|compactor bag|nyloflume|pack cover|rain cover|waterproof cover/i.test(String(item.name))
        && /^backpack/i.test(catKey(answer.category));
      var proved = sleepWear || packWaterproofing;
      if (notes) {
        var wide = null;
        try { wide = detect(String(item.name) + ' ' + notes); } catch (_) { wide = null; }
        proved = !!(wide && wide.category && sameCat(wide.category, stored));
      }
      // A word the OLD rules fired on is proof wherever it appears — the row's
      // notes OR its own name. "Bike Mobile Holder Clip" has the `clip` that
      // used to mean "tent stake" in its NAME and no notes at all, and a row
      // with no notes could not be proved by anything but the pack rule before.
      var haystack = (String(item.name) + ' ' + notes).trim();
      for (var w = 0; !proved && w < LEGACY_LEAK_WORDS.length; w++) {
        var leak = LEGACY_LEAK_WORDS[w];
        if (sameCat(leak.category, stored) && leak.regex.test(haystack)) proved = true;
      }
      if (!proved && !notes && /^\s*Backpack\b/i.test(stored)) {
        // Nothing but a pack is carried IN a pack, so a non-pack name is proof
        // enough there — and only under the PACK sub (a liner or a cover is
        // gear IN the pack and is left exactly as it is).
        var sub = String(item.subcategory == null ? '' : item.subcategory);
        var subTail = (sub.indexOf('>') !== -1) ? sub.split('>').pop().trim() : sub.trim();
        proved = !subTail || /^pack$/i.test(subTail);
      }
      if (!proved) {
        // A STORED LABEL can prove it without any notes. `1-layer`, `base layer`,
        // `pants`, `hat` are a foreign file's words, and the taxonomy maps them
        // (GearTaxonomy.classifyImportCategory, the same mapper the importer
        // uses). When one of the row's own tags maps to the category its NAME
        // answers ‹and the row is stored somewhere else›, the row was labelled as
        // one thing and filed as another — a Reebok long-sleeve tee carrying the
        // tag `1-layer` sat in Essentials › First Aid that way.
        var tagList = Array.isArray(item.tags) ? item.tags
          : (typeof item.tags === 'string' ? item.tags.split(/[;,|]/) : []);
        for (var tg = 0; tg < tagList.length && !proved; tg++) {
          var label = String(tagList[tg] == null ? '' : tagList[tg]).trim();
          if (!label) continue;
          var mapped = null;
          try {
            mapped = (tax && typeof tax.classifyImportCategory === 'function')
              ? tax.classifyImportCategory(label, String(item.name)) : null;
          } catch (_) { mapped = null; }
          if (mapped && mapped.category && sameCat(mapped.category, answer.category)) proved = true;
        }
      }
      if (!proved) continue;
      var nextCat = answer.category;
      if (tax && typeof tax.normalizeCategory === 'function' && typeof tax.isCanonical === 'function') {
        var canonical = false;
        try { canonical = tax.isCanonical(tax.normalizeCategory(answer.category)); } catch (_) { canonical = false; }
        if (!canonical) continue;
        try {
          var norm = tax.normalizeCategory(answer.category);
          nextCat = (typeof tax.storageId === 'function') ? tax.storageId(norm) : answer.category;
        } catch (_) { nextCat = answer.category; }
      }
      item.category = nextCat;
      item.subcategory = answer.subCategory ? (nextCat + '>' + answer.subCategory) : '';
      try { delete item.isBackpack; } catch (_) { item.isBackpack = false; }
      try { delete item.capacityL; } catch (_) { /* noop */ }
      try { delete item.comfortWeightG; } catch (_) { /* noop */ }
      changed = true;
    }
    return changed;
  }

  window.globalGearDetection = {
    detect: detect,
    // The importer's entry point: the NAME outranks a description keyword (see
    // `detectItem`). `detect` stays the one-string brain both read.
    detectItem: detectItem,
    // The stored-row repair for the rows the old rule refiled (see above).
    repairTextRefiledRows: repairTextRefiledRows,
    // Same parsers the detector uses — an import column that names a
    // temperature or an activity in the file's words ('11º to 6º',
    // 'Trail running') is normalized instead of stored as prose.
    tempBandsFor: _tempHintBands,
    activitiesFor: _activityHintIds
  };
})();

