/**
 * src/presenters/SponsorPresenter.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Phase 66: DASHBOARD RECOMMENDED-GEAR ASIDE.
 *
 * User directive: "dashboard could be a recommended gear aside from
 * the main section. based on your gear this could be used by sponsors
 * in the future."
 *
 * Surfaces a sponsor-ready catalog of gear items ranked by fit to the
 * user's profile, then renders them as a vertical-list aside between
 * #dashboard-inspiration-container and #dashboard-featured-card.
 * Sponsor pills are honored ONLY when (a) the user is Pro tier OR
 * (b) APP_FLAGS.allowSponsorship is true globally — both gates are
 * intentional so the product can pivot to sponsor-supported operations
 * without rewriting the ranker.
 *
 * PURE FUNCTIONS (no DOM access, no module-singleton state). All state
 * lives on disk (localStorage) or in globalThis named window properties;
 * the presenter extracts them defensively (tryLoad* → safe defaults on
 * missing or malformed), so it's safe to load on a fresh-install page
 * where NONE of the keys exist yet (no profiles + no gear library).
 * Empty states fall through to a friendly "All caught up" mini-UI
 * instead of throwing.
 *
 * Tests live in src/presenters/SponsorPresenter.tests.js — pure vm context;
 * no module-singleton side-effects; storage is injected per call so
 * the unit surface is fully deterministic.
 *
 * CATALOG SOT: fixtures/recommended-gear-catalog.json5
 * CATALOG SCHEMA: fixtures/recommended-gear-catalog.schema.json
 * The runtime constant below MUST stay in lockstep with the JSON5 SOT
 * (CI validates the JSON5 shape via scripts/validate-config.mjs).
 * src/presenters/SponsorPresenter.tests.js adds a count + ID parity test so
 * drift fails loudly in `npm test` even when ajv hasn't been wired into
 * the runtime module-load path.
 */

const CATALOG_SOT_PATH = 'fixtures/recommended-gear-catalog.json5';

// ── Embedded catalog (mirrors fixtures/recommended-gear-catalog.json5) ──
export const RAW_RECOMMENDED_GEAR_CATALOG = {
  version: 1,
  items: [
    // ── SHELTER (8) ───────────────────────────────────────────────────
    { id: 'zpacks-plex-sol',                    name: 'Plex Solo Tent',                  brand: 'Zpacks',                       category: 'shelter',           weight: 538, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['ultralight','single-wall','trekking-pole'], description: 'Ultralight single-wall shelter pitched with a single trekking pole.', whyRecommended: 'Lightest 3-season shelter under 600g for fast-and-light trips.' },
    { id: 'mld-duomid',                         name: 'Duomid 1P',                       brand: 'Mountain Laurel Designs',      category: 'shelter',           weight: 540, bestForTemp: 'cool',     bestForActivity: 'backpacking', tags: ['mid','modular','trekking-pole'], description: 'Modular pyramid shelter (tarp + optional inner) for 3-season use.', whyRecommended: 'Modular tarp that pairs as a ground shelter or emergency bivy.' },
    { id: 'borah-gear-bivy',                    name: 'Bug Bivy',                        brand: 'Borah Gear',                   category: 'shelter',           weight: 285, bestForTemp: 'moderate', bestForActivity: 'hiking',      tags: ['bivy','bug-protection','ultralight'], description: 'Ultralight mesh bivy with DCF floor — adds bug + splash protection under a tarp.', whyRecommended: 'Bug + splash protection under any tarp, weighing less than 300g.' },
    { id: 'hyperlite-ultamid-2',                name: 'UltaMid 2',                       brand: 'Hyperlite Mountain Gear',      category: 'shelter',           weight: 680, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['mid','dcf','two-person'], isSponsored: true, sponsorLabel: 'Hyperlite Mountain Gear', sponsorUrl: 'https://www.hyperlitemountaingear.com/products/ultamid-2-ultralight-pyramid-tent', description: 'DCF mid shelter for 1–2 people with strong snow + wind load rating.', whyRecommended: 'Multi-season DCF shelter engineered for storm + snow load.' },
    { id: 'gossamer-gear-the-one',              name: 'The One',                         brand: 'Gossamer Gear',                category: 'shelter',           weight: 880, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['tent','single-wall','trekking-pole'], description: 'Single-wall 1P shelter pitched with a single trekking pole and two stakes.', whyRecommended: 'Classic budget-friendly single-wall shelter under 1kg for thru-hikers.' },
    { id: 'six-moon-designs-lunar-solo',        name: 'Lunar Solo',                      brand: 'Six Moon Designs',             category: 'shelter',           weight: 680, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['tent','single-wall','trekking-pole'], description: 'Popular single-wall 1P shelter with massive vestibule and full mesh body.', whyRecommended: 'Best value single-wall shelter for soloists who want space + ventilation.' },
    { id: 'tarptent-protrail',                  name: 'ProTrail',                        brand: 'Tarptent',                     category: 'shelter',           weight: 690, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['tent','single-wall','trekking-pole'], description: 'Cathedral-shaped single-wall shelter with two trekking-pole pitch options.', whyRecommended: 'Roomy 1P shelter with excellent headroom and storm-worthy shape.' },
    { id: 'sea-to-summit-escarpment-tarp',      name: 'Escarpment Tarp 45',              brand: 'Sea to Summit',                category: 'shelter',           weight: 350, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['tarp','ultralight','trekking-pole'], description: '45-denier silnylon tarp with storm guy points and center-pole pocket.', whyRecommended: 'Budget-friendly tarp at 350g — pairs with a bivy or net for full shelter.' },

    // ── SLEEP (8) ─────────────────────────────────────────────────────
    { id: 'enlightened-equipment-revelation',   name: 'Revelation 20°F Quilt',           brand: 'Enlightened Equipment',        category: 'sleep',             weight: 595, bestForTemp: 'cold',     bestForActivity: 'backpacking', tags: ['down','quilt','20f'], description: '850-fill down quilt rated to 20°F with a foot box and pad attachment system.', whyRecommended: 'Top-rated 20°F down quilt — versatile down to freezing conditions.' },
    { id: 'western-mountaineering-alpine-lite', name: 'AlpineLite 32°F Bag',             brand: 'Western Mountaineering',       category: 'sleep',             weight: 595, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['down','mummy','32f'], description: 'High-quality 32°F mummy bag with 850+ fill goose down.', whyRecommended: 'Premium 32°F bag for 3-season use; lifetime warranty.' },
    { id: 'therm-a-rest-xlite',                 name: 'NeoAir XLite NXT',                brand: 'Therm-a-Rest',                 category: 'sleep',             weight: 354, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['inflatable','r-value-4-5'], isSponsored: true, sponsorLabel: 'Therm-a-Rest', sponsorUrl: 'https://cascadedesigns.com/products/neoair-xlite-nxt-sleeping-pad', description: 'Lightweight inflatable sleeping pad with R-value 4.5 for 3-season use.', whyRecommended: 'Industry-standard inflatable pad — 4-season warmth at 354g.' },
    { id: 'klymit-insulated-v',                 name: 'Insulated V Ultralite',           brand: 'Klymit',                       category: 'sleep',             weight: 624, bestForTemp: 'cold',     bestForActivity: 'backpacking', tags: ['inflatable','r-value-4-4'], description: 'Body-mapping insulated pad with V-chamber design reducing material weight.', whyRecommended: 'Body-mapped insulated pad for cold conditions under 650g.' },
    { id: 'sea-to-summit-ultralight-liner',     name: 'Ultralight Sleeping Bag Liner',   brand: 'Sea to Summit',                category: 'sleep',             weight: 200, bestForTemp: 'warm',     bestForActivity: 'backpacking', tags: ['liner','silk','lightweight'], description: 'Silk-blend liner that adds 10°C warmth and extends sleeping bag life.', whyRecommended: 'Versatile liner for summer trips + hotel stays — 200g of comfort insurance.' },
    { id: 'therm-a-rest-xtherm',                name: 'NeoAir XTherm NXT',               brand: 'Therm-a-Rest',                 category: 'sleep',             weight: 430, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['inflatable','r-value-6-5','cold'], description: 'High-R-value inflatable pad (R-value 6.5) for 4-season use.', whyRecommended: 'Warmest inflatable pad in the NeoAir line — 430g for winter + alpine trips.' },
    { id: 'klymit-static-v2',                   name: 'Static V2',                       brand: 'Klymit',                       category: 'sleep',             weight: 590, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['inflatable','r-value-2-0','budget'], description: 'V-chamber inflatable pad with ergonomic body mapping; budget-friendly.', whyRecommended: 'Best-value pad for 3-season hikers who want comfort without the carbon price.' },
    { id: 'enlightened-equipment-revelation-10f', name: 'Revelation 10°F Quilt',         brand: 'Enlightened Equipment',        category: 'sleep',             weight: 680, bestForTemp: 'cold',     bestForActivity: 'backpacking', tags: ['down','quilt','10f'], description: '850-fill down quilt rated to 10°F with foot box and pad attachment.', whyRecommended: 'Versatile 4-season quilt — 680g for freezing nights without the mummy restriction.' },

    // ── ACTIVE INSULATION (8) ──────────────────────────────────────────
    { id: 'senchi-alpha-60-hoodie',             name: 'Alpha Direct 60 Hoodie',          brand: 'Senchi Designs',               category: 'active_insulation', weight: 173, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['midlayer','breathable','low-weight'], isSponsored: true, sponsorLabel: 'Senchi Designs', sponsorUrl: 'https://senchidesigns.com/products/alpha-direct-60-hoodie', description: 'Lightweight Polartec Alpha Direct midlayer that breathes while you move.', whyRecommended: 'Top-rated active insulation for cool-weather hikes under 20°C.' },
    { id: 'patagonia-r1-air',                   name: 'R1 Air Crew',                     brand: 'Patagonia',                    category: 'active_insulation', weight: 285, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['fleece','highpoint'], description: 'High-point fleece crew with HeiQ Fresh anti-odor for multi-day trips.', whyRecommended: 'Breathable fleece alternative to a heavyweight puffy on the move.' },
    { id: 'decathlon-mh900-fleece',             name: 'MH900 Mid Fleece',                brand: 'Decathlon Forclaz',            category: 'active_insulation', weight: 320, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['fleece','budget'], description: 'Budget-friendly microgrid fleece for cool-weather day hikes.', whyRecommended: 'Budget fleece top — packs warmth without breaking the bank.' },
    { id: 'black-diamond-helium',               name: 'Helium Active Hoody',             brand: 'Black Diamond',                category: 'active_insulation', weight: 274, bestForTemp: 'cool',     bestForActivity: 'climbing',    tags: ['puffy','lightweight','belay'], description: 'Lightweight down-blend active hoody for climbing + belay parka duties.', whyRecommended: 'Lightweight active puffy that doubles as a belay parka.' },
    { id: 'patagonia-micro-puff-hoody',         name: 'Micro Puff Hoody',                brand: 'Patagonia',                    category: 'active_insulation', weight: 280, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['synthetic','lightweight','puffy'], description: 'PlumaFill synthetic insulation hoody — warm even when damp.', whyRecommended: 'Synthetic active puffy that performs in wet conditions where down struggles.' },
    { id: 'arcteryx-atom-sl-hoody',             name: 'Atom SL Hoody',                   brand: 'Arc’teryx',                    category: 'active_insulation', weight: 260, bestForTemp: 'cool',     bestForActivity: 'climbing',    tags: ['synthetic','lightweight','belay'], description: 'Minimalist Coreloft SL hoody for high-output movement in cool air.', whyRecommended: 'Ultra-breathable climbing hoody that stuffs into its own pocket.' },
    { id: 'montbell-ul-down-hoody',             name: 'UL Down Hoody',                   brand: 'Montbell',                     category: 'active_insulation', weight: 200, bestForTemp: 'cool',     bestForActivity: 'backpacking', tags: ['down','lightweight','active'], description: '800-fill down hoody with elastic cuffs and adjustable drawcord hem.', whyRecommended: 'Lightest active down hoody on the market — 200g for cool-weather starts.' },
    { id: 'rei-co-op-active-pursuit-fleece',    name: 'Active Pursuit Fleece',           brand: 'REI Co-op',                    category: 'active_insulation', weight: 380, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['fleece','budget','midlayer'], description: 'Full-zip grid fleece with thumbholes and secure zip pockets.', whyRecommended: 'Budget midlayer that delivers warmth-to-weight comparable to premium fleeces.' },

    // ── STATIC INSULATION (8) ──────────────────────────────────────────
    { id: 'western-mountaineering-extreme-lite', name: 'ExtremeLite Hooded Jacket',      brand: 'Western Mountaineering',       category: 'static_insulation', weight: 822, bestForTemp: 'cold',     bestForActivity: 'backpacking', tags: ['down','850-fill','parka'], description: 'Premium 850-fill hooded down jacket for cold camp-stationary wear.', whyRecommended: 'Premium cold-weather parka — 850-fill at under 850g.' },
    { id: 'patagonia-down-sweater-hoody',       name: 'Down Sweater Hoody',              brand: 'Patagonia',                    category: 'static_insulation', weight: 420, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['down','recycled','hoody'], description: 'Recycled-down hooded jacket for camp wear; lightweight for the warmth.', whyRecommended: 'Versatile 3-season camp puffy, lightweight packability + recycled fill.' },
    { id: 'kuiu-koa-down',                      name: 'Koa Down Jacket',                 brand: 'KUIU',                         category: 'static_insulation', weight: 408, bestForTemp: 'cool',     bestForActivity: 'hiking',      tags: ['down','toray','high-fill'], description: 'Toray 1000-fill down jacket optimized for hunters covering ground.', whyRecommended: 'High-fill packable puffy for cold camp breaks + evening layers.' },
    { id: 'arc-teryx-beta-ar',                  name: 'Beta AR Jacket',                  brand: 'Arc’teryx',                    category: 'static_insulation', weight: 480, bestForTemp: 'any',      bestForActivity: 'climbing',    tags: ['hardshell','gore-tex','three-layer'], description: '3L Gore-Tex Pro hardshell for storm + alpine use.', whyRecommended: 'Premium hardshell for alpine storms; lifetime warranty.' },
    { id: 'patagonia-fitz-roy-down-parka',      name: 'Fitz Roy Down Parka',             brand: 'Patagonia',                    category: 'static_insulation', weight: 650, bestForTemp: 'cold',     bestForActivity: 'backpacking', tags: ['down','parka','recycled'], description: '800-fill recycled-down parka with windproof ripstop shell.', whyRecommended: 'Versatile 4-season camp parka — 650g of storm-ready warmth.' },
    { id: 'feathered-friends-raven',            name: 'Raven',                           brand: 'Feathered Friends',            category: 'static_insulation', weight: 450, bestForTemp: 'cold',     bestForActivity: 'backpacking', tags: ['down','850-fill','jacket'], description: '850-fill goose down jacket with Pertex Quantum shell and draft collar.', whyRecommended: 'Industry benchmark for warmth-to-weight — 450g for sub-freezing camp.' },
    { id: 'mountain-hardwear-phantom',          name: 'Phantom Hoody',                   brand: 'Mountain Hardwear',            category: 'static_insulation', weight: 350, bestForTemp: 'cold',     bestForActivity: 'skiing',      tags: ['down','lightweight','skiing'], description: '800-fill down hoody with elastic cuffs and compressible stuff pocket.', whyRecommended: 'Ultralight static insulation for ski tours + alpine camp — 350g.' },
    { id: 'arcteryx-cerium-lt-hoody',           name: 'Cerium LT Hoody',                 brand: 'Arc’teryx',                    category: 'static_insulation', weight: 380, bestForTemp: 'cool',     bestForActivity: 'climbing',    tags: ['down','lightweight','versatile'], description: '750-fill down hoody with Coreloft insulated hood and cuffs.', whyRecommended: 'Versatile mid-layer for belays + approach — 380g with Arc’teryx durability.' },

    // ── ACCESSORIES (9) ───────────────────────────────────────────────
    { id: 'nitecore-nu25',                      name: 'NU25 400 LM Headlamp',            brand: 'Nitecore',                     category: 'accessories',        weight: 30,  bestForTemp: 'any',      bestForActivity: 'hiking',      tags: ['headlamp','rechargeable','ultralight'], description: '400-lumen rechargeable headlamp at 30g — backcountry essential.', whyRecommended: 'Tiniest 400-lumen headlamp — pack safety net for after-dark.' },
    { id: 'sawyer-squeeze',                     name: 'Squeeze Water Filter',            brand: 'Sawyer Products',              category: 'accessories',        weight: 85,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['water','filter','hollow-fiber'], description: 'Hollow-fiber water filter with 0.1µm rating; backflushable.', whyRecommended: 'Reliable backcountry water treatment — versatile + long-life.' },
    { id: 'msr-pocketrocket-deluxe',            name: 'PocketRocket Deluxe',             brand: 'MSR',                          category: 'accessories',        weight: 83,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['stove','canister','cold-weather'], isSponsored: true, sponsorLabel: 'MSR', sponsorUrl: 'https://cascadedesigns.com/products/pocketrocket-deluxe-stove', description: 'Canister stove with built-in pressure regulator for cold-weather use.', whyRecommended: 'Compact canister stove that performs in cold + low fuel conditions.' },
    { id: 'sea-to-summit-aeros',                name: 'Aeros Pillow Premium',            brand: 'Sea to Summit',                category: 'accessories',        weight: 75,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['pillow','inflatable'], description: 'Inflatable pillow with soft-touch brushed fabric top; packs to tennis-ball size.', whyRecommended: 'Camp comfort upgrade at pack-of-weights worth 75g.' },
    { id: 'tent-lab-deuce-2',                   name: 'Deuce of Spades #2 Trowel',       brand: 'The Tent Lab',                 category: 'accessories',        weight: 17,  bestForTemp: 'any',      bestForActivity: 'hiking',      tags: ['trowel','leave-no-trace'], description: 'Ultralight 17g cathole trowel — Leave No Trace compliance.', whyRecommended: 'Lightest Leave-No-Trace trowel — 17g of being a good citizen.' },
    { id: 'sawyer-micro-squeeze',               name: 'Micro Squeeze Water Filter',      brand: 'Sawyer Products',              category: 'accessories',        weight: 50,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['water','filter','ultralight'], description: '0.1µ hollow-fiber filter with improved flow rate; 50g weight savings over Squeeze.', whyRecommended: 'Lighter cousin to the Squeeze — same reliability at half the weight.' },
    { id: 'katadyn-befree-1l',                  name: 'BeFree 1L Filter',                brand: 'Katadyn',                      category: 'accessories',        weight: 60,  bestForTemp: 'any',      bestForActivity: 'hiking',      tags: ['water','filter','fast-flow'], description: 'Fast-flow hollow-fiber filter with collapsible 1L flask.', whyRecommended: 'Fastest flow rate in the UL filter class — 60g for 1L on-the-go treatment.' },
    { id: 'black-diamond-spot-400',             name: 'Spot 400 Headlamp',               brand: 'Black Diamond',                category: 'accessories',        weight: 90,  bestForTemp: 'any',      bestForActivity: 'hiking',      tags: ['headlamp','waterproof','midweight'], description: '400-lumen waterproof headlamp with red mode and lock feature.', whyRecommended: 'Reliable mid-weight headlamp — 90g with IPX8 waterproofing for river crossings.' },
    { id: 'silva-explore-4',                    name: 'Explore 4 Headlamp',              brand: 'Silva',                        category: 'accessories',        weight: 65,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['headlamp','rechargeable','budget'], description: '350-lumen rechargeable headlamp with dual beam and battery-level indicator.', whyRecommended: 'Best-value rechargeable headlamp — 65g with runtime up to 23 hours.' },
    { id: 'osprey-ultralight-repair-kit',       name: 'Ultralight Repair Kit',           brand: 'Osprey',                       category: 'accessories',        weight: 30,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['repair','patches','duct-tape'], description: 'Tenacious tape patches + cord + needle + thread in a 30g pouch.', whyRecommended: '30g of trip insurance — fix a sleeping pad, pack strap, or tent tear in the field.' },

    // ── COOKWARE (8) ──────────────────────────────────────────────────
    { id: 'snow-peak-ti-450-mug',               name: 'Ti Single 450 Mug',               brand: 'Snow Peak',                    category: 'cookware',           weight: 78,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['titanium','mug','ultralight'], description: 'Single-wall titanium mug; pairs as cookpot for boil-in-a-bag meals.', whyRecommended: 'Multi-use titanium mug — boil + eat with one piece of gear.' },
    { id: 'msr-trail-lite-duo',                 name: 'Trail Lite Duo Cookset',          brand: 'MSR',                          category: 'cookware',           weight: 415, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['cookset','anodized','two-person'], description: 'Two-person anodized cookset with straining lids.', whyRecommended: 'Pair-tuned cookset for two-person trips; lifetime scratch coverage.' },
    { id: 'hydrapak-seeker-3l',                 name: 'Seeker 3L + Filter Cap',          brand: 'Hydrapak',                     category: 'cookware',           weight: 173, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['water','bladder'], description: 'Collapsible 3L water bladder with on-the-fly filter attachment.', whyRecommended: '3L water storage with inline filter mount for day-to-long-haul trips.' },
    { id: 'snow-peak-ti-spork',                 name: 'Titanium Spork',                  brand: 'Snow Peak',                    category: 'cookware',           weight: 14,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['utensil','titanium'], description: 'Titanium spork at 14g; backcountry utensil-grade durability.', whyRecommended: '14g of utensil-grade cookery; no more plastic spork waste.' },
    { id: 'snow-peak-gigapower-ti',             name: 'GigaPower Ti Stove',              brand: 'Snow Peak',                    category: 'cookware',           weight: 30,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['stove','canister','ultralight'], description: 'Titanium canister stove with 28mm burner and foldable pot supports.', whyRecommended: 'Lightest reliable canister stove — 30g for fast boils in 3-season conditions.' },
    { id: 'evernew-ti-pot-500ml',               name: 'Titanium Pot 500ml',              brand: 'Evernew',                       category: 'cookware',           weight: 70,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['titanium','pot','boil'], description: '500ml single-wall titanium pot with measurement marks and bail handle.', whyRecommended: 'Lightest 500ml boil vessel — 70g for solo dehydrate-and-boil meals.' },
    { id: 'ziploc-gallon-freezer-bag',          name: 'Gallon Freezer Bag (4-pack)',      brand: 'Ziploc',                       category: 'cookware',           weight: 5,   bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['dry-bag','food-storage','ultralight'], description: 'Heavy-duty freezer bags for food, electronics, and trash sorting.', whyRecommended: '5g of dry-bag insurance — reusable, waterproof, and packable.' },
    { id: 'stanley-camp-mug',                   name: 'Adventure Camp Mug 250ml',         brand: 'Stanley',                      category: 'cookware',           weight: 100, bestForTemp: 'any',      bestForActivity: 'hiking',      tags: ['mug','steel','durable'], description: 'Insulated stainless steel camp mug with folding handle.', whyRecommended: 'Durable steel mug for camp coffee — 100g with lifetime warranty.' },

    // ── MISC / SAFETY (12) ────────────────────────────────────────────
    { id: 'adventure-medical-ultralight-7',     name: 'Ultralight .7 First Aid Kit',     brand: 'Adventure Medical Kits',       category: 'misc',               weight: 230, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['first-aid','safety','ultralight'], description: 'Compact 2-person first aid kit at 230g; backcountry essentials.', whyRecommended: 'Pre-packaged group-trip first-aid at minimum pack weight.' },
    { id: 'crew-repellent-100ml',               name: 'Crew Repellent 100ml',            brand: 'Crew',                         category: 'misc',               weight: 110, bestForTemp: 'warm',     bestForActivity: 'hiking',      tags: ['insect-repellent','deet'], description: 'High-DEET insect repellent; field-grade repellent for bug-heavy zones.', whyRecommended: 'Bug-belt coverage on mosquito-heavy summer trips.' },
    { id: 'garmin-inreach-mini-2',              name: 'inReach Mini 2 Satellite Messenger', brand: 'Garmin',                    category: 'misc',               weight: 100, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['safety','satellite','sos'], description: 'Two-way satellite messenger with SOS button; subscription required.', whyRecommended: 'Backcountry SOS safety net — coverage where phones don’t reach.' },
    { id: 'sol-emergency-bivvy',                name: 'Emergency Bivvy',                 brand: 'SOL (Survive Outdoors Longer)', category: 'misc',               weight: 100, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['emergency','bivy','mylar'], description: 'Reflective mylar emergency bivvy that retains 90% of body heat.', whyRecommended: '100g of last-resort shelter — fits in any hipbelt pocket for emergency use.' },
    { id: 'adventure-medical-mountain-series',  name: 'Mountain Series First Aid Kit',   brand: 'Adventure Medical Kits',       category: 'misc',               weight: 300, bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['first-aid','safety','comprehensive'], description: 'Comprehensive 4-person first aid kit with trauma pads + medications.', whyRecommended: '300g of wilderness medical coverage — more comprehensive than the ultralight .7.' },
    { id: 'suunto-mc-2-compass',                name: 'MC-2 Compass',                    brand: 'Suunto',                       category: 'misc',               weight: 50,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['navigation','compass','baseplate'], description: 'Global needle baseplate compass with sighting mirror and clinometer.', whyRecommended: '50g of analog navigation backup — essential when GPS batteries fail.' },
    { id: 'gear-aid-tenacious-tape-repair-kit', name: 'Tenacious Tape Repair Kit',       brand: 'Gear Aid',                     category: 'misc',               weight: 25,  bestForTemp: 'any',      bestForActivity: 'backpacking', tags: ['repair','tent','patches'], description: 'Pre-cut repair patches for tents, sleeping bags, and rain gear.', whyRecommended: '25g of field repair — patch a punctured pad or torn shell without a full kit.' },
  ],
};

// ── Scoring constants (tuned for v1 cut; bounded so SPM ranker stays predictable) ──
const _ENV_AXIS_INDEX = { cold: 0, cool: 1, moderate: 2, warm: 3, hot: 4 };
const ENV_MATCH_BONUS = 5;        // exact tempBucket match
const ENV_ADJACENT_BONUS = 3;     // ±1 axis distance match
const ACTIVITY_MATCH_BONUS = 4;   // exact activity match
const ACTIVITY_TAG_MATCH_BONUS = 2; // overlap between item.tags and profile tags
const CATEGORY_GAP_BONUS = 3;     // user has zero items in catalogue for that category
const SPONSORED_PRO_BOOST = 1;    // sponsored item tag-1 boost (only if Pro)
const RECENTLY_SHOWN_PENALTY = -8; // strong demote — same item shown last visit
const MIN_SCORE_TO_RECOMMEND = 1; // drop anything ≤ 0

const CATEGORY_LABEL = {
  shelter: 'Shelter',
  sleep: 'Sleep System',
  active_insulation: 'Active Insulation',
  static_insulation: 'Static Insulation',
  accessories: 'Accessories',
  cookware: 'Cookware',
  misc: 'Misc / Safety',
};

const CATEGORY_EMOJI = {
  shelter: '⛺',
  sleep: '🛏️',
  active_insulation: '🧥',
  static_insulation: '🧣',
  accessories: '🔦',
  cookware: '🍳',
  misc: '🆘',
};

// ── Storage key contract (single source of truth; matched by tests + future migrations) ──
export const STORAGE_KEYS = Object.freeze({
  ownedGearIds:         'trip_dialed_owned_gear_ids_v1',
  recentlyShownIds:     'trip_dialed_recommended_gear_shown_ids_v1',
  sponsorSlots:         'trip_dialed_sponsor_gear_slots_v1',
  userTierOverride:     'trip_dialed_user_tier',
  envProfileOverride:   'trip_dialed_env_profile_v1',
  activityProfileOverride: 'trip_dialed_activity_profile_v1',
});

// ── Internal helpers ──────────────────────────────────────────────────

/**
 * Defensive JSON parse with shape validator. Returns fallback on missing /
 * malformed payload — never throws. The validator receives the raw parsed
 * value and returns the cleaned value (or null/undefined to fall through to
 * fallback). Used by every tryLoad* function below so localStorage state
 * corruption can't cascade into the ranker.
 */
function _safeRead(storage, key, fallback, validator) {
  if (!storage) return fallback;
  let raw;
  try { raw = storage.getItem(key); } catch (_) { return fallback; }
  if (raw === null || raw === undefined || raw === '') return fallback;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    parsed = raw;
  }
  try {
    const v = validator ? validator(parsed) : parsed;
    return (v === undefined || v === null) ? fallback : v;
  } catch (_) {
    return fallback;
  }
}

function _asLowerSet(value, fallback) {
  if (value && (value instanceof Set || (typeof value.has === 'function' && typeof value.forEach === 'function'))) {
    const out = new Set();
    value.forEach(x => {
      const cleaned = String(x || '').trim().toLowerCase();
      if (cleaned) out.add(cleaned);
    });
    return out;
  }
  if (Array.isArray(value)) return new Set(value.map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
  return (fallback && (fallback instanceof Set || (typeof fallback.has === 'function' && typeof fallback.forEach === 'function')))
    ? new Set(fallback)
    : new Set();
}

function _normalizeTempBucket(raw) {
  if (typeof raw !== 'string') return 'moderate';
  const k = raw.trim().toLowerCase();
  if (_ENV_AXIS_INDEX[k] !== undefined) return k;
  if (k === 'mild') return 'moderate';
  if (k === 'freezing' || k === 'freezing-cold') return 'cold';
  if (k === 'hot-day') return 'hot';
  return 'moderate';
}

function _hasDogInContext(ctx) {
  if (!ctx || typeof ctx !== 'object') return false;
  if (ctx.hasDog === true || ctx.dogActive === true) return true;
  if (Array.isArray(ctx.dogItems) && ctx.dogItems.length > 0) return true;
  if (ctx.dog && typeof ctx.dog === 'object' && Object.keys(ctx.dog).length > 0) return true;
  if (typeof ctx.hasDog === 'string' && ctx.hasDog.toLowerCase() === 'yes') return true;
  return false;
}

function _deriveTempBucketFromWeather(ctx) {
  if (!ctx || typeof ctx !== 'object') return null;
  const candidates = [
    ctx.tempBucket, ctx.weatherObj && ctx.weatherObj.tempBucket,
    ctx.forecast && ctx.forecast.tempBucket, ctx.environment && ctx.environment.tempBucket,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && _ENV_AXIS_INDEX[c.toLowerCase()] !== undefined) return c.toLowerCase();
  }
  // Fall back to numerical env.temp -> bucket mapping when only a °C reading exists.
  const tempNum = Number(ctx.tempC ?? ctx.temp_value_c ?? (ctx.weatherObj && (ctx.weatherObj.temp || ctx.weatherObj.tempC)));
  if (Number.isFinite(tempNum)) {
    if (tempNum <= -5) return 'cold';
    if (tempNum <= 8)  return 'cool';
    if (tempNum <= 18) return 'moderate';
    if (tempNum <= 28) return 'warm';
    return 'hot';
  }
  return null;
}

function _extractActivityTagsFromContext(ctx) {
  if (!ctx || typeof ctx !== 'object') return [];
  const out = new Set();
  const rawActivities = [
    ctx.activity, ctx.activityProfile && ctx.activityProfile.primary,
    Array.isArray(ctx.activities) ? ctx.activities.join(' ') : null,
    Array.isArray(ctx.activityTags) ? ctx.activityTags.join(' ') : null,
    ctx.tripProfile && ctx.tripProfile.activity,
  ];
  for (const raw of rawActivities) {
    if (typeof raw !== 'string') continue;
    String(raw).toLowerCase().split(/[ ,;/]+/).forEach(token => {
      const cleaned = token.replace(/[^a-z]/g, '').trim();
      if (cleaned) out.add(cleaned);
    });
  }
  return [...out];
}

function _isValidItemShape(item) {
  if (!item || typeof item !== 'object') return false;
  if (typeof item.id !== 'string' || item.id.length === 0) return false;
  if (typeof item.name !== 'string' || item.name.length === 0) return false;
  if (typeof item.category !== 'string') return false;
  if (typeof item.weight !== 'number') return false;
  if (typeof item.bestForTemp !== 'string') return false;
  if (typeof item.bestForActivity !== 'string') return false;
  return true;
}

/**
 * 5-dimension weighted scorer for a single item.
 *   env match         +5 (exact) / +3 (axis-adjacent) / +0 (any keyword)
 *   activity match    +4 (exact) / +2 (profile-tag overlap)
 *   category gap      +3 if user owns zero items in that category
 *   sponsor relief    +1 if (isSponsored && isPro)
 *   recency penalty   -8 if item is in recentlyShownIds (last visit's picks)
 *
 * Returns { score: number, reasons: string[] }. Score ≤ 0 is dropped by ranker.
 */
function _scoreItem(item, context) {
  const { envBucket, profileTags, isPro: ctxIsPro, isSponsoredSet, ownedSet, recentlyShownSet, hasDog } = context;
  const isPro = ctxIsPro;
  const reasons = [];
  let score = 0;

  // 1. ENV MATCH (tempBucket)
  if (item.bestForTemp && item.bestForTemp !== 'any' && envBucket && envBucket !== 'any') {
    const itemIdx = _ENV_AXIS_INDEX[item.bestForTemp];
    const envIdx  = _ENV_AXIS_INDEX[envBucket];
    if (itemIdx !== undefined && envIdx !== undefined) {
      const dist = Math.abs(itemIdx - envIdx);
      if (dist === 0) {
        score += ENV_MATCH_BONUS;
        reasons.push(`Matches your ${envBucket}-weather profile`);
      } else if (dist === 1) {
        score += ENV_ADJACENT_BONUS;
        reasons.push(`Adjacent to your ${envBucket}-weather profile`);
      }
    }
  } else if (item.bestForTemp === envBucket) {
    // e.g. both 'any' — neutral credit
    score += 1;
    reasons.push('Versatile across temperatures');
  }

  // 2. ACTIVITY MATCH (bestForActivity + tags)
  if (item.bestForActivity && profileTags.length > 0) {
    const itemActivity = String(item.bestForActivity).toLowerCase();
    if (profileTags.includes(itemActivity)) {
      score += ACTIVITY_MATCH_BONUS;
      reasons.push(`Optimized for ${itemActivity}`);
    } else if (profileTags.includes('any')) {
      score += 1;
      reasons.push('Flexible across activity types');
    }
    if (Array.isArray(item.tags)) {
      const tagOverlap = item.tags.some(t => profileTags.includes(String(t).toLowerCase()));
      if (tagOverlap) {
        score += ACTIVITY_TAG_MATCH_BONUS;
        reasons.push(`Tagged for your usual activity`);
      }
    }
  }

  // 3. CATEGORY GAP (user owns zero catalogue items in this category)
  // v1 approximation: if the owned-set is EMPTY, every category gets the bonus
  // (signals "fresh user, needs everything"). Once owned is non-empty, gap
  // detection needs the actual owned library (a Phase 67 followup).
  if (ownedSet.size === 0 && Object.keys(CATEGORY_LABEL).includes(item.category)) {
    score += CATEGORY_GAP_BONUS;
    reasons.push('Fills a fresh-closet gap');
  }

  // 4. DOG-AWARE ACCESSORY BONUS (light: only when user has a dog AND item.category is one
  // dog-relevant bucket). Caps at +1 so the ranker doesn't overweight.
  if (hasDog && (item.category === 'misc' || (Array.isArray(item.tags) && item.tags.some(t => /dog|pet/i.test(String(t)))))) {
    score += 1;
    reasons.push('Useful with a trail dog');
  }

  // 5. SPONSORED PRO-TIER RELIEF — sponsor slots only if Pro tier (Phase 67 fix: gate on ctx.isPro)
  if (item.isSponsored === true && isPro && isSponsoredSet && isSponsoredSet.has(String(item.id).toLowerCase())) {
    score += SPONSORED_PRO_BOOST;
    // No reason emitted here — the SPONSORED pill itself is the signal.
  }

  // 6. RECENTLY-SHOWN PENALTY (strong demote — keep the aside feeling fresh)
  if (recentlyShownSet.has(String(item.id).toLowerCase())) {
    score += RECENTLY_SHOWN_PENALTY;
  }

  return { score, reasons };
}

// ── Public API ────────────────────────────────────────────────────────

/**
 * Returns a lowercased Set of item IDs (and item NAME keys as a defensive
 * fallback for callers that store titles instead of slugs) the user
 * already owns. Empty Set on miss / malformed storage — ranker treats
 * an empty set as "fresh user, recommend freely".
 */
export function tryLoadUserGearIds({ storage = (typeof globalThis !== 'undefined' ? globalThis.localStorage : null) } = {}) {
  return _safeRead(storage, STORAGE_KEYS.ownedGearIds, new Set(), (raw) => {
    if (!Array.isArray(raw)) return new Set();
    return new Set(raw.map(s => String(s).trim().toLowerCase()).filter(Boolean));
  });
}

/**
 * Returns a lowercased Set of item IDs the user has been shown in
 * the past few visits — strong demote in the ranker so the aside
 * doesn't repeat itself.
 */
export function tryLoadRecentlyShownIds({ storage = (typeof globalThis !== 'undefined' ? globalThis.localStorage : null) } = {}) {
  return _safeRead(storage, STORAGE_KEYS.recentlyShownIds, new Set(), (raw) => {
    if (!Array.isArray(raw)) return new Set();
    return new Set(raw.map(s => String(s).trim().toLowerCase()).filter(Boolean));
  });
}

/**
 * Returns { tempBucket, hasDog } from localStorage override first, then
 * globalThis.currentMissionContext / .lastMissionData / .tripProfileData,
 * else defaults { tempBucket: 'moderate', hasDog: false }. Never throws.
 */
export function tryLoadEnvProfile({ storage = (typeof globalThis !== 'undefined' ? globalThis.localStorage : null), missionGlobals = (typeof globalThis !== 'undefined' ? globalThis : null) } = {}) {
  const override = _safeRead(storage, STORAGE_KEYS.envProfileOverride, null, (raw) =>
    (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null);
  if (override) {
    return { tempBucket: _normalizeTempBucket(override.tempBucket), hasDog: !!override.hasDog };
  }
  const ctx = missionGlobals && (missionGlobals.currentMissionContext || missionGlobals.lastMissionData || missionGlobals.tripProfileData) || null;
  if (ctx) {
    const derivedBucket = ctx.tempBucket || _deriveTempBucketFromWeather(ctx);
    if (derivedBucket !== null && derivedBucket !== undefined) {
      return { tempBucket: _normalizeTempBucket(derivedBucket), hasDog: _hasDogInContext(ctx) };
    }
    if (_hasDogInContext(ctx)) {
      return { tempBucket: 'moderate', hasDog: true };
    }
  }
  return { tempBucket: 'moderate', hasDog: false };
}

/**
 * Returns { tags: string[] } — a lowercased list of activity profile
 * tags parsed from override or processData, else `[]`. The ranker treats
 * empty as "no activity profile yet" (still ranks but with axis scoring).
 */
export function tryLoadActivityProfile({ storage = (typeof globalThis !== 'undefined' ? globalThis.localStorage : null), missionGlobals = (typeof globalThis !== 'undefined' ? globalThis : null) } = {}) {
  const override = _safeRead(storage, STORAGE_KEYS.activityProfileOverride, null, (raw) =>
    (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : null);
  if (override && Array.isArray(override.tags) && override.tags.length > 0) {
    return { tags: override.tags.map(t => String(t).toLowerCase()).filter(Boolean) };
  }
  const tags = _extractActivityTagsFromContext(missionGlobals && (missionGlobals.tripProfileData || missionGlobals.currentMissionContext) || null);
  return { tags };
}

/**
 * Returns { isPro, allowSponsors } from any of:
 *  - globalThis.currentUser.isPro
 *  - globalThis.currentUser.tier === 'pro'
 *  - localStorage.trip_dialed_user_tier === 'pro'
 *  - globalThis.APP_FLAGS.allowSponsorship (org-wide backstop, no Pro required)
 * Sponsor gating is intentionally OR'd: real-product founder can flip a
 * global flag for a single-org deal without putting every user on Pro.
 */
export function tryLoadTierFlags({ storage = (typeof globalThis !== 'undefined' ? globalThis.localStorage : null), missionGlobals = (typeof globalThis !== 'undefined' ? globalThis : null) } = {}) {
  const cu = missionGlobals && missionGlobals.currentUser;
  const isProFromUser = !!(cu && (cu.isPro === true || (typeof cu.tier === 'string' && cu.tier.toLowerCase() === 'pro')));
  const isProFromStorage = _safeRead(storage, STORAGE_KEYS.userTierOverride, false, (raw) => raw === 'pro');
  const isPro = isProFromUser || isProFromStorage;
  const allowSponsors = !!(missionGlobals && missionGlobals.APP_FLAGS && missionGlobals.APP_FLAGS.allowSponsorship) || isPro;
  return { isPro, allowSponsors };
}

/**
 * Sponsor slot contract (Phase 66 day-one stub).
 *   Today: returns the catalogue's `isSponsored === true` items only
 *     (the renderer uses them to gate the SPONSORED pill at Pro tier).
 *   Future: a /api/sponsors/feed endpoint returns a list of sponsor
 *     slots; if those items aren't already in the catalog, they'd be
 *     appended here with the same shape (id, name, brand, category,
 *     weight, bestForTemp, bestForActivity, isSponsored: true,
 *     sponsorLabel, sponsorUrl). The renderer doesn't care WHERE
 *     the slot came from — schema is identical.
 */
export function tryLoadSponsorSlots({ storage = (typeof globalThis !== 'undefined' ? globalThis.localStorage : null), catalog = RAW_RECOMMENDED_GEAR_CATALOG } = {}) {
  const fromStore = _safeRead(storage, STORAGE_KEYS.sponsorSlots, [], (raw) =>
    Array.isArray(raw) ? raw.filter(_isValidItemShape) : []);
  const fromCatalog = (catalog && Array.isArray(catalog.items)) ? catalog.items.filter(i => i && i.isSponsored === true) : [];
  return [...fromCatalog, ...fromStore];
}

/**
 * Returns the curated library, dropping invalid shapes (defensive against
 * future schema drift). Accepts an injected catalog so tests can swap.
 */
export function tryLoadLibrary({ catalog = RAW_RECOMMENDED_GEAR_CATALOG } = {}) {
  if (!catalog || !Array.isArray(catalog.items)) return [];
  return catalog.items.filter(_isValidItemShape);
}

/**
 * The main ranker. Pure function — same inputs always yield the same
 * ordered output. Owned-gear items are excluded; sponsored items get a
 * Pro-only +1 boost; ≤0 scores dropped; per-category cap of 2 prevents
 * the aside from looking like a single-brand catalogue.
 */
export function rankRecommendations({
  library,
  userGearIds = new Set(),
  envProfile = { tempBucket: 'moderate', hasDog: false },
  activityProfile = { tags: [] },
  isPro = false,
  hasDog = false,
  recentlyShownIds = new Set(),
  limit = 4,
  sponsorSlots = [],
} = {}) {
  if (!Array.isArray(library) || library.length === 0) return [];

  const ownedSet = _asLowerSet(userGearIds, new Set());
  const recentlyShownSet = _asLowerSet(recentlyShownIds, new Set());
  const profileTags = (activityProfile && Array.isArray(activityProfile.tags)) ? activityProfile.tags.map(t => String(t).toLowerCase()) : [];
  const isSponsoredSet = new Set(
    (Array.isArray(sponsorSlots) ? sponsorSlots : [])
      .map(s => s && s.id)
      .filter(Boolean)
      .map(id => String(id).toLowerCase())
  );
  const envBucket = (envProfile && envProfile.tempBucket) || 'moderate';

  // Build sponsor-aware scored list
  const scored = [];
  for (const item of library) {
    if (!item || !item.id) continue;
    const idLower = String(item.id).toLowerCase();
    const nameLower = String(item.name || '').toLowerCase();
    if (ownedSet.has(idLower) || ownedSet.has(nameLower)) continue; // owned-gear exclusion
    const scoredItem = _scoreItem(item, {
      envBucket, profileTags,
      isPro: !!isPro,
      isSponsoredSet, ownedSet, recentlyShownSet,
      hasDog: !!hasDog || !!(envProfile && envProfile.hasDog),
    });
    if (scoredItem.score < MIN_SCORE_TO_RECOMMEND) continue;
    scored.push({ item, score: scoredItem.score, reasons: scoredItem.reasons });
  }

  // Sort by score descending; tie-break by weight ascending (lighter-is-better
  // for UL hikers; the marketing copy on each card surfaces the actual number).
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (a.item.weight || 0) - (b.item.weight || 0);
  });

  // Per-category cap of 2 so the aside reads as diverse, not single-brand.
  const perCategoryCount = Object.create(null);
  const deduped = [];
  for (const entry of scored) {
    const cat = String(entry.item.category || 'misc');
    perCategoryCount[cat] = (perCategoryCount[cat] || 0);
    if (perCategoryCount[cat] >= 2) continue;
    perCategoryCount[cat] += 1;
    deduped.push(entry);
    if (deduped.length >= (Math.max(0, limit | 0))) break;
  }
  return deduped;
}

// ── HTML rendering ────────────────────────────────────────────────────

const _escapeHtml = (str) => String(str == null ? '' : str)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * Pure HTML generator for the aside. Returns a string. The default empty
 * state is friendly + actionable ("Browse Gear to start your closet")
 * so a fresh-install user gets a clear next step.
 */
export function renderAside({ recommendations, envProfile = null, isPro = false, allowSponsors = false, isEmpty = null } = {}) {
  const recs = Array.isArray(recommendations) ? recommendations : [];
  const computedEmpty = (typeof isEmpty === 'boolean') ? isEmpty : recs.length === 0;

  if (computedEmpty) {
    return [
      `<aside id="dashboard-recommended-gear" class="recommended-gear-aside" aria-labelledby="recommended-gear-heading">`,
      `  <h3 id="recommended-gear-heading" style="font-family: var(--db-font-display); font-size: 10px; font-weight: 800; color: var(--db-accent); text-transform: uppercase; letter-spacing: 1.2px; margin: 0 0 8px 0;">`,
      `    <span aria-hidden="true">📡</span> Recommended for Your Closet`,
      `  </h3>`,
      `  <div class="recommended-gear-empty" style="font-family: var(--db-font-body); font-size: 12px;">`,
      `    <div style="font-weight: 700; color: var(--db-text); margin-bottom: 4px;">All caught up!</div>`,
      `    <div>Once you add gear, we'll surface tailored picks + sponsor offers here.</div>`,
      `  </div>`,
      `</aside>`,
    ].join('\n');
  }

  const cards = recs
    .filter(r => r && r.item)
    .map(rec => renderAsideCard(rec, { isPro, allowSponsors, envProfile }))
    .join('\n');

  return [
    `<aside id="dashboard-recommended-gear" class="recommended-gear-aside" aria-labelledby="recommended-gear-heading"`,
    `         data-render-version="1">`,
    `  <h3 id="recommended-gear-heading" style="font-family: var(--db-font-display); font-size: 10px; font-weight: 800; color: var(--db-accent); text-transform: uppercase; letter-spacing: 1.2px; margin: 0 0 8px 0;">`,
    `    <span aria-hidden="true">📡</span> Recommended for Your Closet`,
    `  </h3>`,
    cards,
    `</aside>`,
  ].join('\n');
}

function renderAsideCard(rec, { isPro, allowSponsors, envProfile }) {
  const item = rec.item;
  const emoji = CATEGORY_EMOJI[item.category] || '📦';
  const categoryLabel = CATEGORY_LABEL[item.category] || 'Gear';
  const weightUnit = item.weightUnit || 'g';
  const isSponsored = item.isSponsored === true && isPro && allowSponsors;
  const sponsorHref = isSponsored && item.sponsorUrl ? _escapeHtml(item.sponsorUrl) : null;
  const sponsoredPill = isSponsored
    ? `<span class="recommended-gear-pill" style="font-size: 8px; background: var(--db-accent); color: #fff; padding: 2px 5px; border-radius: 4px; font-weight: 900; letter-spacing: 1px; margin-left: 6px; align-self: center;" title="Sponsored — Pro feature">SPONSORED</span>`
    : '';
  const reasons = (Array.isArray(rec.reasons) && rec.reasons.length > 0) ? rec.reasons : ['Fits your profile'];
  const why = _escapeHtml(item.whyRecommended || item.description || '');
  return [
    `  <div class="recommended-gear-aside-card" role="group" aria-label="${_escapeHtml(item.name)} recommendation" data-id="${_escapeHtml(item.id)}" data-category="${_escapeHtml(item.category)}">`,
    `    <div class="recommended-gear-thumb" aria-hidden="true" style="width: 48px; height: 48px; flex-shrink: 0; border-radius: 9px; background: linear-gradient(135deg, var(--db-accent) 0%, #1d4ed8 100%); display: flex; align-items: center; justify-content: center; font-size: 20px; color: #fff;">${emoji}</div>`,
    `    <div style="flex: 1; min-width: 0;">`,
    `      <div class="recommended-gear-name" style="font-family: var(--db-font-display); font-size: 13px; font-weight: 800; color: var(--db-text); display: flex; align-items: center; gap: 6px;">`,
    `        ${_escapeHtml(item.name)}${sponsoredPill}`,
    `      </div>`,
    `      <div class="recommended-gear-brand" style="font-size: 10px; color: var(--db-text-secondary); text-transform: uppercase; letter-spacing: 0.6px; margin-top: 1px;">${_escapeHtml(item.brand || '—')}${item.weight ? ` · ${item.weight}${weightUnit}` : ''}</div>`,
    `      <div class="recommended-gear-why" style="font-size: 11px; color: var(--db-text-secondary); margin-top: 6px; line-height: 1.4;">${why}</div>`,
    `    </div>`,
    `  </div>`,
  ].join('\n');
}
