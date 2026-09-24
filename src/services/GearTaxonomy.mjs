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
 * correctly after the migration.
 *
 * Usage:
 *   import { GearTaxonomy } from '/js/services/GearTaxonomy.mjs';
 *   GearTaxonomy.normalizeCategory('Nutrition 🍳') // → 'Cook & Hydration'
 *   GearTaxonomy.resolveCategory(item)             // Sleep→Shelter aware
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

const ORDER = Object.freeze([
  'Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other',
]);

// Canonical category → { label, icon, color, subs }. `subs` is the display
// taxonomy the gear edit dialog uses; it is intentionally a plain array (the
// dialog maps id → label itself for its localized pill rows).
const CATEGORIES = Object.freeze({
  'Clothing': {
    label: 'Clothing', icon: '🧥', color: '#38bdf8',
    // Clothing subcategory ORDER is the body-part progression (user request):
    // head (Accessories, Gloves) → torso (Active Layer, Camp Layer, Shell) →
    // legs (Bottoms) → bottom/feet (Socks, Shoes). This is the SINGLE source
    // of truth — GearOptimizerPanel, GearEditDialog, GearPackWidget and
    // GearClosetPanel all render their Clothing subs in this order.
    subs: Object.freeze(['Accessories', 'Gloves', 'Active Layer', 'Camp Layer', 'Shell', 'Bottoms', 'Socks', 'Shoes']),
  },
  'Companion': {
    label: 'Companion', icon: '🐕', color: '#52d399',
    subs: Object.freeze(['Dog Gear', 'Dog Sleep']),
  },
  'Sleep': {
    label: 'Sleep', icon: '🛌', color: '#a78bfa',
    subs: Object.freeze(['Pad', 'Bag', 'Top', 'Bottoms', 'Accessories']),
  },
  'Shelter': {
    label: 'Shelter', icon: '⛺', color: '#60a5fa',
    subs: Object.freeze(['Tent', 'Tarp', 'Bivy', 'Groundsheet', 'Footprint', 'Stakes']),
  },
  'Cook & Hydration': {
    label: 'Cook & Hydration', icon: '🍳', color: '#f472b6',
    // Winter Fuel is a role, not a second stove. Existing rows stored under
    // Stove remain valid; name-based GearKit/Gear Pack classification moves
    // recognized winter fuel into this new optional subcategory at read time.
    subs: Object.freeze(['Stove', 'Winter Fuel', 'Cookware', 'Filter', 'Bottle', 'Food']),
  },
  'Essentials': {
    label: 'Essentials', icon: '🧭', color: '#f59e0b',
    // 'Pack' is the backpack-as-gear subcategory (docs/backpack-gear-feature.md
    // §3.1a): an owned backpack is a first-class, capacity-aware item. Kept
    // first so the dialog's Essentials row opens on the Pack sub for legacy
    // Essentials>Pack backpacks and the optimizer's pre-filled pack cells.
    subs: Object.freeze(['Pack', 'Navigation', 'First Aid', 'Headlamp', 'Repair', 'Sun Protection']),
  },
  'Other': {
    label: 'Other', icon: '📦', color: '#94a3b8',
    subs: Object.freeze([]),
  },
});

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
  { re: /^cloth/i, key: 'Clothing' },
  { re: /^comp/i, key: 'Companion' },
  { re: /^dog/i, key: 'Companion' },
  { re: /^pet/i, key: 'Companion' },
  { re: /^shelter/i, key: 'Shelter' },
  { re: /^tent/i, key: 'Shelter' },
  { re: /^sleep/i, key: 'Sleep' },
  { re: /^nutr/i, key: 'Cook & Hydration' },
  { re: /^cook/i, key: 'Cook & Hydration' },
  { re: /^food/i, key: 'Cook & Hydration' },
  { re: /^hydr/i, key: 'Cook & Hydration' },
  { re: /^essent/i, key: 'Essentials' },
  { re: /^gear/i, key: 'Essentials' },
  { re: /^med/i, key: 'Essentials' },
  { re: /^other/i, key: 'Other' },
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
    const parts = String(tokens[i]).split('>');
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

/** Resolve an item's category, taking its subcategory + name into account.
 *  Legacy 'Sleep' items whose subcategory/name is a shelter element are
 *  reclassified into 'Shelter' (the pre-migration data stored tents as
 *  'Sleep 🛌 > Tent'). */
function resolveCategory(item) {
  if (!item) return 'Other';
  const key = normalizeCategory(item.category);
  if (key === 'Sleep') {
    if (_isShelterSub(item.subcategory)) return 'Shelter';
    const name = ((item.name || item.item) || '').toString();
    if (SHELTER_NAME_RE.test(name)) return 'Shelter';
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

function subs(key) {
  const m = meta(key);
  return m ? m.subs.slice() : [];
}

/** The emoji-suffixed STORAGE id ('Clothing 🧥', 'Cook & Hydration 🍳',
 *  'Shelter ⛺') — the format the gear edit dialog + detection service persist
 *  in the closet/database. Distinct from the bare display key used for group
 *  headers. */
function storageId(key) {
  const m = meta(key);
  return m ? (m.label + ' ' + m.icon) : normalizeCategory(key);
}

const GearTaxonomy = {
  ORDER,
  CATEGORIES,
  normalizeCategory,
  resolveCategory,
  isCanonical,
  label,
  icon,
  color,
  subs,
  storageId,
};

if (typeof window !== 'undefined') {
  window.GearTaxonomy = GearTaxonomy;
}

export { GearTaxonomy };
