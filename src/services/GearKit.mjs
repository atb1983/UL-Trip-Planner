/**
 * src/services/GearKit.mjs
 * ─────────────────────────────────────────────────────────────────────────
 * Canonical gear recommendation vocabulary shared by the Gear Optimizer
 * panel and the Gear Pack widget.
 *
 * Before this module each surface hand-maintained its own copy of the
 * temperature bands + color grading, the recommendation catalog (SUGGEST),
 * the activity vocabulary, the layer classifier, weight formatting, and the
 * badge semantics — and they drifted. The two surfaces now derive their
 * recommendations from the SAME data and methods:
 *
 *   • `TEMPS` + `bandForTemp`  — the 8 temperature bands and their canonical
 *     color grading (lt0 red → 0–5 purple → 5–15 cyan → 15+ gold). A trip at
 *     18°C maps to `gt18` — the exact row the optimizer shows for >18°C.
 *   • `matchForBandActivity`   — the best-for matcher (item.bestForTemp ×
 *     item.bestForActivity with 'any' wildcards). The pack and the optimizer
 *     call it with the same band + activity, so they recommend the SAME gear.
 *   • `SUGGEST`                — the expert gap-fill catalog (MUST/rec) used
 *     when the closet has no rated match for a layer.
 *   • `requiredLayers`         — which layers are essential per category and
 *     temperature band (the optimizer's coverage model).
 *   • `layerFor`               — canonical subcategory-driven layer classifier
 *     (how we "recognize elements": a 'Socks' subcategory is the socks layer).
 *   • `fmtWt`/`wtLabel`/`wtNum`— one weight formatting, everywhere.
 *   • badge vocabulary (must / rec / reuse / any) + escape helpers.
 *
 * Bridge: attaches to `window.GearKit` when a window exists. This is the
 * THIRD sanctioned service window-bridge alongside `window.ConnectionMonitor`
 * and `window.GearTaxonomy` (AGENTS.md §8): classic include-pipeline
  * consumers (GearPackWidget) cannot `import`, so they
 * read the kit through the bridge at call time (mount/open, after the
 * deferred module block has run). ESM consumers may import the named export
 * — it resolves to the same module instance via the shared
 * `/js/services/GearKit.mjs` URL.
 *
 * This module is intentionally self-contained (no imports): the classic
 * test harnesses strip ESM and run it inside a VM sandbox to seed the
 * bridge, exactly like GearTaxonomy.
 */

// ═══ Escaping ═══════════════════════════════════════════════════════════
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escAttr(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// ═══ Temperature bands — canonical grading ═══════════════════════════════
// Every band gets its OWN tone so the matrix rows and chips are uniquely
// identifiable at a glance: lt0 red (freeze danger) → light purple → purple →
// indigo → cyan → teal → gold → gt18 orange (hot). Do not reuse a color
// across bands — the previous 4-tone grading made neighboring rows look
// identical (user report: repeated colors).
var TEMPS = [
  { key: 'lt0',        label: '<0°C',    icon: '🏔️', color: '#fca5a5' },
  { key: 'range0_2',   label: '0–2°C',   icon: '🧊', color: '#d8b4fe' },
  { key: 'range2_5',   label: '2–5°C',   icon: '❄️', color: '#c4b5fd' },
  { key: 'range5_8',   label: '5–8°C',   icon: '🥶', color: '#a5b4fc' },
  { key: 'range8_12',  label: '8–12°C',  icon: '🌤️', color: '#67e8f9' },
  { key: 'range12_15', label: '12–15°C', icon: '🍃', color: '#5eead4' },
  { key: 'range15_18', label: '15–18°C', icon: '☀️', color: '#fcd34d' },
  { key: 'gt18',       label: '>18°C',   icon: '🔥', color: '#fb923c' }
];
var TEMP_IDX = {};
(function () { for (var i = 0; i < TEMPS.length; i++) TEMP_IDX[TEMPS[i].key] = i; })();

var TEMP_KEY_NORM = {
  'any': 'any', 'range_gt18': 'gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
  'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'range_lt0': 'lt0'
};
var TEMP_TOKEN_BY_KEY = {
  'any': 'any', 'gt18': 'range_gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
  'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'lt0': 'range_lt0'
};
var TEMP_LEGACY = { 'cold': 'range_lt0', 'cool': 'range0_2', 'moderate': 'range5_8', 'mild': 'range8_12', 'warm': 'range15_18', 'hot': 'range_gt18' };

function normTempKey(key) {
  var k = String(key == null ? '' : key).toLowerCase().trim();
  if (TEMP_KEY_NORM[k]) return TEMP_KEY_NORM[k];
  // Canonical short keys ('lt0', 'range0_2', …) are already normalized.
  if (TEMP_IDX[k] != null) return k;
  if (TEMP_LEGACY[k]) return TEMP_KEY_NORM[TEMP_LEGACY[k]];
  return 'any';
}

function tempByKey(k) {
  for (var t = 0; t < TEMPS.length; t++) if (TEMPS[t].key === k) return TEMPS[t];
  return null;
}

// CSS background value for an item's temperature span, derived ONLY from the
// canonical TEMPS colors — the single source of truth for the temp palette
// (the optimizer's chip micro-bars and any future surface must not hardcode
// their own hex gradients). 'any' → the full cold→warm spectrum. Multi-band
// items get an ordered gradient (cold→warm by band index); single-band items
// return a solid color. Returns a full 'background:...;' declaration.
function tempGradient(tempArr) {
  var keys = Array.isArray(tempArr) && tempArr.length ? tempArr.slice() : ['any'];
  var hasAny = false;
  var seen = {};
  var ordered = [];
  for (var i = 0; i < keys.length; i++) {
    // Canonical short keys (lt0, range0_2, …) resolve via tempByKey first;
    // legacy tokens (range_lt0, cold, …) fall back to normTempKey.
    var k = tempByKey(keys[i]) ? keys[i] : normTempKey(keys[i]);
    if (k === 'any') { hasAny = true; break; }
    if (seen[k]) continue;
    seen[k] = true;
    ordered.push(k);
  }
  if (hasAny || !ordered.length) {
    // Full canonical spectrum, cold→warm — every band's own tone (lt0 red →
    // → light purple → purple → indigo → cyan → teal → gold → gt18 orange),
    // with consecutive duplicate tones collapsed.
    var spec = [];
    for (var w = 0; w < TEMPS.length; w++) {
      if (spec[spec.length - 1] !== TEMPS[w].color) spec.push(TEMPS[w].color);
    }
    return 'background:linear-gradient(90deg,' + spec.join(',') + ');';
  }
  ordered.sort(function (a, b) {
    var ia = TEMP_IDX[a] != null ? TEMP_IDX[a] : TEMPS.length;
    var ib = TEMP_IDX[b] != null ? TEMP_IDX[b] : TEMPS.length;
    return ia - ib;
  });
  var stops = [];
  for (var j = 0; j < ordered.length; j++) {
    var band = tempByKey(ordered[j]);
    if (band && stops[stops.length - 1] !== band.color) stops.push(band.color);
  }
  if (stops.length === 1) return 'background:' + stops[0] + ';';
  return 'background:linear-gradient(90deg,' + stops.join(',') + ');';
}

// Temperature band containing a live temperature (e.g. a trip's forecast or
// the simulator slider): 18 → 'gt18', the exact row the optimizer renders.
function bandForTemp(temp) {
  var t = Number(temp);
  if (isNaN(t)) return 'range5_8';
  if (t < 0) return 'lt0';
  if (t <= 2) return 'range0_2';
  if (t <= 5) return 'range2_5';
  if (t <= 8) return 'range5_8';
  if (t <= 12) return 'range8_12';
  if (t <= 15) return 'range12_15';
  if (t <= 18) return 'range15_18';
  return 'gt18';
}

// Universal temperature color for display (text / chip coloring).
// Mid-range (15–30 °C) is neutral white; above 30 °C ramps through
// yellow → orange → red → deep red; below 15 °C keeps the existing
// cool-side grading (blue → cyan → green).
function tempColorForDisplay(temp) {
  var t = Number(temp);
  if (isNaN(t)) return '#ffffff';
  if (t <= 0)  return '#93c5fd'; // blue — cold
  if (t <= 8)  return '#67e8f9'; // cyan — cool
  if (t < 15)  return '#6ee7b7'; // green — mild
  if (t <= 30) return '#ffffff'; // white — comfortable
  if (t <= 34) return '#facc15'; // yellow — warm
  if (t <= 36) return '#fb923c'; // orange — hot
  if (t <= 38) return '#ef4444'; // red — very hot
  return '#dc2626';              // deep red — extreme
}

// ═══ Activity vocabulary — tints, names, sub-labels, icons ══════════════
// ONE source for everything the surfaces render per activity: the icon, the
// human label, the short css class, the TINT color (activity badge / axis
// accent), the SUB-activity name (pick-option headline like 'Hiking / Trek')
// and the pick-option description. Previously the optimizer's activity
// picker hardcoded icons + labels + sub-labels + descriptions inline and the
// tint lived only as per-class CSS in the optimizer panel.
var ACT_BASE_ICONS = { hiking: '🏔️', walk: '🚶', running: '🏃', cycling: '🚴' };
var ACT_BASE_CLS = { hiking: 'hike', walk: 'walk', running: 'run', cycling: 'cyc' };
var ACT_ID_LABELS = { hiking: 'Hiking', walk: 'Walk', running: 'Running', cycling: 'Cycling' };
// Tint colors — the canonical per-activity hues (matched to the optimizer's
// existing .gop-ab-* badge tints so the canonical values ARE the UI today).
var ACT_BASE_COLORS = { hiking: '#10b981', walk: '#60a5fa', running: '#f43f5e', cycling: '#22d3ee' };
// Sub-activity names (pick-option headlines).
var ACT_SUB_LABELS = {
  hiking: 'Hiking / Trek', walk: 'Casual Walk', running: 'Trail Running', cycling: 'Bikepacking / Cycle'
};
// Pick-option descriptions.
var ACT_DESCRIPTIONS = {
  hiking: 'Multi-day trails & mountain routes',
  walk: 'Easy day walks & town strolls',
  running: 'Fast light running kits',
  cycling: 'Bike touring & commuting'
};
var ACT_ID_NORM = {
  'any': 'any', 'hiking': 'hiking', 'hike': 'hiking', 'backpacking': 'hiking',
  'walk': 'walk', 'walking': 'walk', 'running': 'running', 'run': 'running',
  'cycling': 'cycling', 'cycle': 'cycling', 'biking': 'cycling',
  'camping': 'camping', 'camp': 'camping', 'climbing': 'climbing', 'climb': 'climbing'
};
var ACT_TOKEN_BY_KEY = { 'any': 'any', 'hiking': 'hiking', 'walk': 'walk', 'running': 'running', 'cycling': 'cycling', 'camping': 'camping', 'climbing': 'climbing' };

function normActivityId(label) {
  var k = String(label == null ? '' : label).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  return ACT_ID_NORM[k] || k;
}

function actDisplay(id) {
  var k = String(id == null ? '' : id).toLowerCase().trim();
  if (ACT_ID_LABELS[k]) return ACT_ID_LABELS[k];
  if (!k) return 'All';
  return k.replace(/(^|\s|-)([a-z])/g, function (m, p1, p2) { return p1 + p2.toUpperCase(); });
}

// Full per-activity render metadata — the single lookup for picker rows,
// axis badges and tints: { key, icon, label, sub, desc, color, cls }. Unknown
// ids get the neutral defaults ('📍', Title-cased name, no tint).
function actMeta(id) {
  var k = normActivityId(id);
  if (k === 'any') return { key: 'any', icon: '🎯', label: 'All Activities', sub: '', desc: '', color: '', cls: 'any' };
  return {
    key: k,
    icon: ACT_BASE_ICONS[k] || '📍',
    label: ACT_ID_LABELS[k] || actDisplay(k),
    sub: ACT_SUB_LABELS[k] || '',
    desc: ACT_DESCRIPTIONS[k] || '',
    color: ACT_BASE_COLORS[k] || '',
    cls: ACT_BASE_CLS[k] || 'oth'
  };
}

// Human labels for an item's activity array ('any activity' when wildcarded).
function actLabels(actArr) {
  if (!actArr) return '';
  if (actArr.indexOf('any') !== -1) return 'any activity';
  var names = [];
  for (var i = 0; i < actArr.length; i++) names.push(actDisplay(actArr[i]));
  return names.join(', ');
}

// Wildcard label for an item with any-temp / any-activity ratings.
// "any act" was shortened to "any" (user request) — the matrix chip tag
// uppercases it, so it rendered as "ANY ACT" next to "ANY TEMP".
function anyLabel(item) {
  var tAny = item && item.temp && item.temp.indexOf('any') !== -1;
  var aAny = item && item.act && item.act.indexOf('any') !== -1;
  if (tAny && aAny) return 'any';
  if (tAny) return 'any temp';
  return 'any';
}

// ═══ Badge-chip vocabulary — single source of truth ═════════════════════
// The emoji + label format shared by the Gear Closet detail chips, the
// optimizer's temp tags and the pack's picker temp column. Accepts BOTH the
// short canonical keys ('lt0') and the legacy 'range_lt0' tokens the gear
// forms store, so every surface can label a stored value identically.
function tempBadgeLabel(raw) {
  var key = normTempKey(raw);
  if (key === 'any') return '\uD83C\uDF21\uFE0F Any Temp';
  var band = tempByKey(key);
  return band ? band.icon + ' ' + band.label : String(raw == null ? '' : raw);
}

// Activity badge chip — same emoji + title format as the temp chips.
function actBadgeLabel(raw) {
  var id = String(raw == null ? '' : raw).toLowerCase().trim();
  if (id === 'any') return '\uD83C\uDF1F Any Activity';
  var norm = normActivityId(id);
  var ico = ACT_BASE_ICONS[norm];
  if (!ico) {
    if (norm === 'camping') ico = '\uD83C\uDFD5\uFE0F';
    else if (norm === 'climbing') ico = '\uD83E\uDDD7';
    else ico = '\uD83C\uDFC3\u200D\u2642\uFE0F';
  }
  return ico + ' ' + actDisplay(norm);
}

// ═══ Weight formatting — one formatter everywhere ═══════════════════════
// Raw closet item → grams (0 when absent). Accepts the DTO `weight` field.
function wtNum(item) {
  var raw = item && (item.weight != null ? item.weight : (item.weightNum != null ? item.weightNum : item.wt));
  if (typeof raw === 'string') {
    var match = raw.match(/^\s*(-?(?:\d+(?:\.\d*)?|\.\d+))\s*(kg|g)?\s*$/i);
    if (match) {
      var n = Number(match[1]);
      return match[2] && match[2].toLowerCase() === 'kg' ? n * 1000 : n;
    }
  }
  var n = Number(raw);
  return isNaN(n) ? 0 : n;
}

// Raw closet item → display weight ('124 g'); '' when unset.
function wtLabel(raw) {
  if (!raw || raw.weight == null || raw.weight === '') return '';
  var n = Number(raw.weight);
  if (isNaN(n)) return '';
  return Math.round(n) + ' ' + (raw.unit || 'g');
}

// Grams → compact display ('1.25 kg' / '124 g'); '--' when unknown.
function fmtWt(g) {
  if (g == null || isNaN(g)) return '--';
  if (g >= 1000) return (g / 1000).toFixed(2) + ' kg';
  return Math.round(g) + ' g';
}

// ═══ Kit categories (no temperature matrix — binary checklists) ══════════
var KIT_CATS = ['Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
function isKit(catKey) { return KIT_CATS.indexOf(catKey) !== -1; }

// Runtime mirror of the fixture's layerClassifier. GearKit.tests.js compares
// these lists with the canonical JSON5 so a spec edit cannot silently drift
// from the browser recommendation engine.
var LAYER_CLASSIFIER = {
  'Clothing': {
    active: ['active', 'base', 't-shirt', 'shirt', 'jersey', 'hoodie', 'hoody', 'sunhoodie', 'sun hoodie', 'tank'],
    static: ['camp', 'insulation', 'puffy', 'down', 'parka', 'fleece', 'midlayer', 'vest', 'sweater'],
    shell: ['shell', 'windbreaker', 'windshirt', 'hardshell', 'softshell', 'rain jacket', 'poncho', 'anorak'],
    bottom: ['bottom', 'pants', 'shorts', 'leggings', 'tights', 'trousers', 'wind pants', 'rain pants'],
    socks: ['sock', 'socks', 'liner socks', 'merino socks', 'booties'],
    shoes: ['shoe', 'shoes', 'sandals', 'trail running', 'boots', 'footwear', 'runners'],
    gloves: ['glove', 'gloves', 'mitt', 'mitts', 'mittens', 'liner gloves', 'overmitts'],
    acc: ['accessor', 'accessory', 'beanie', 'hat', 'cap', 'buff', 'gaiter', 'balaclava', 'sunglasses', 'headband']
  },
  'Sleep': {
    pad: ['pad', 'mat', 'mattress', 'air pad', 'foam pad', 'ccf'],
    bag: ['bag', 'quilt', 'sleeping bag', 'liner', 'blanket', 'mummy bag'],
    top: ['top', 'shirt', 'hoodie', 'fleece', 'thermal top', 'sleep shirt'],
    bottom: ['bottom', 'pants', 'tights', 'leggings', 'thermal bottoms', 'sleep bottoms'],
    acc: ['accessor', 'beanie', 'buff', 'socks', 'cap', 'pillow', 'sleep socks', 'camp booties']
  },
  'Shelter': {
    tent: ['tent', 'shelter', 'pyramid', 'freestanding', 'trekking pole tent', 'dome'],
    tarp: ['tarp', 'flat tarp', 'shaped tarp', 'catenary tarp', 'poncho tarp'],
    bivy: ['bivy', 'bivvy', 'bug bivy', 'net shelter', 'mesh inner', 'tyvek bivy'],
    ground: ['ground', 'groundsheet', 'tyvek', 'polycro', 'footprint'],
    foot: ['footprint', 'foot'],
    stakes: ['stake', 'stakes', 'pegs', 'guylines', 'tensioners']
  },
  'Cook & Hydration': {
    stove: ['stove', 'burner', 'alcohol stove', 'gas stove', 'canister stove', 'wood stove', 'solid fuel'],
    cookware: ['cook', 'pot', 'pan', 'mug', 'spoon', 'spork', 'utensil', 'windscreen', 'cold soak', 'cup'],
    filter: ['filter', 'purifier', 'tablets', 'drops', 'squeeze', 'gravity filter', 'chemical treatment'],
    bottle: ['bottle', 'flask', 'bladder', 'reservoir', 'dromedary', 'canteen', 'water pouch'],
    food: ['food', 'meal', 'bag', 'bear canister', 'ursack', 'food bag', 'odor proof'],
    'winter-fuel': ['winter gas', 'isobutane', 'white gas', 'fuel mix', 'four season fuel']
  },
  'Essentials': {
    nav: ['navigation', 'gps', 'map', 'compass', 'inreach', 'satellite', 'beacon', 'altimeter'],
    first: ['first aid', 'fak', 'medical', 'bandages', 'blister', 'tweezers', 'meds', 'antiseptic'],
    light: ['headlamp', 'lamp', 'light', 'torch', 'lantern', 'batteries'],
    repair: ['repair', 'tape', 'patch', 'sewing', 'cord', 'tenacious tape', 'duct tape'],
    sun: ['sun', 'sunscreen', 'sunglasses', 'lip balm', 'sun protection'],
    power: ['power bank', 'battery', 'cable', 'solar', 'charger', 'cord'],
    hygiene: ['trowel', 'wipes', 'soap', 'bidet', 'sanitizer', 'toothbrush', 'toothpaste', 'toilet paper']
  },
  'Companion': {
    dog: ['companion', 'pet', 'dog', 'coat', 'harness', 'leash', 'booties', 'bowl', 'backpack', 'collar', 'safety light'],
    'dog-sleep': ['companion sleep', 'pet sleep', 'dog sleep', 'pet bed', 'pet pad', 'pet sleeping bag', 'pet fleece']
  },
  'Other': { Other: ['other', 'misc', 'miscellaneous', 'wallet', 'keys', 'id', 'trekking poles', 'camera'] }
};

function classifierLayer(catKey, token, name) {
  var spec = LAYER_CLASSIFIER[catKey] || {};
  var layers = Object.keys(spec);
  for (var i = 0; i < layers.length; i++) {
    var keywords = spec[layers[i]] || [];
    for (var j = 0; j < keywords.length; j++) {
      if (token.indexOf(keywords[j]) !== -1 || name.indexOf(keywords[j]) !== -1) return layers[i];
    }
  }
  return '';
}

// ═══ Layer classifier — canonical subcategory-driven ════════════════════
// How both surfaces "recognize elements": an item's subcategory token
// ('Clothing 🧥>Socks') maps 1:1 onto the layer column. Tolerates prefixed
// values; falls back to the bare category label when no subcategory exists.
// Returns the layer key ('active', 'static', 'shell', …, 'Other') or ''
// when the category's subs don't recognize the token.
function layerFor(item, catKey) {
  var sub = String(item.subcategory || '').toLowerCase();
  var token = sub;
  // Backpack main category (Gear Optimizer rail leads with the pack): every
  // item bucketed there maps to the single 'pack' carry column. Additive —
  // no other consumer passes this catKey today.
  if (catKey === 'Backpack') return 'pack';
  var name = String(item.name || item.item || '').toLowerCase();
  var gt = token.indexOf('>');
  if (gt >= 0) token = token.slice(gt + 1);
  token = token.replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  if (!token) token = String(item.category || '').replace(/[^a-z0-9 ]/g, '').trim();
  if (catKey === 'Clothing') {
    if (token.indexOf('active') >= 0) return 'active';
    if (token.indexOf('camp') >= 0 || token.indexOf('insulation') >= 0 || token.indexOf('puffy') >= 0 || token.indexOf('down') >= 0) return 'static';
    if (token.indexOf('shell') >= 0) return 'shell';
    if (token.indexOf('bottom') >= 0) return 'bottom';
    if (token.indexOf('sock') >= 0) return 'socks';
    if (token.indexOf('shoe') >= 0) return 'shoes';
    if (token.indexOf('glove') >= 0) return 'gloves';
    if (token.indexOf('accessor') >= 0) return 'acc';
    if (token.indexOf('base') >= 0) return 'active';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Companion') {
    if (token.indexOf('sleep') >= 0) return 'dog-sleep';
    return classifierLayer(catKey, token, name) || 'dog';
  }
  if (catKey === 'Sleep') {
    if (token.indexOf('pad') >= 0) return 'pad';
    if (token.indexOf('bag') >= 0 || token.indexOf('quilt') >= 0) return 'bag';
    if (token.indexOf('top') >= 0) return 'top';
    if (token.indexOf('bottom') >= 0) return 'bottom';
    if (token.indexOf('accessor') >= 0) return 'acc';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Shelter') {
    if (token.indexOf('tent') >= 0) return 'tent';
    if (token.indexOf('tarp') >= 0) return 'tarp';
    if (token.indexOf('bivy') >= 0) return 'bivy';
    if (token.indexOf('ground') >= 0 || token.indexOf('footprint') >= 0) return 'ground';
    if (token.indexOf('foot') >= 0) return 'foot';
    if (token.indexOf('stake') >= 0) return 'stakes';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Cook & Hydration') {
    // Fuel is a distinct recommendation role, not another stove candidate.
    // The name check intentionally runs before the legacy `Stove`
    // subcategory so old rows such as `Cook & Hydration>Stove / Winter Gas
    // Mix` are separated without rewriting persisted closet data.
    if (token.indexOf('winter fuel') >= 0 || /winter gas|isobutane|white gas|four[ -]season fuel|fuel mix/.test(name)) return 'winter-fuel';
    if (token.indexOf('stove') >= 0) return 'stove';
    if (token.indexOf('cook') >= 0 || token.indexOf('pot') >= 0 || token.indexOf('pan') >= 0 || token.indexOf('utensil') >= 0) return 'cookware';
    if (token.indexOf('filter') >= 0) return 'filter';
    if (token.indexOf('bottle') >= 0 || token.indexOf('bladder') >= 0 || token.indexOf('dromedary') >= 0 || token.indexOf('reservoir') >= 0) return 'bottle';
    if (token.indexOf('food') >= 0 || token.indexOf('meal') >= 0) return 'food';
    return classifierLayer(catKey, token, name);
  }
  if (catKey === 'Essentials') {
    if (token.indexOf('navigation') >= 0 || token.indexOf('gps') >= 0 || token.indexOf('map') >= 0 || token.indexOf('compass') >= 0) return 'nav';
    if (token.indexOf('first aid') >= 0 || token.indexOf('fak') >= 0 || token.indexOf('medic') >= 0) return 'first';
    if (token.indexOf('headlamp') >= 0 || token.indexOf('lamp') >= 0 || token.indexOf('light') >= 0) return 'light';
    if (token.indexOf('repair') >= 0 || token.indexOf('tape') >= 0 || token.indexOf('patch') >= 0) return 'repair';
    if (token.indexOf('sun') >= 0 || token.indexOf('sunscreen') >= 0 || token.indexOf('sunglasses') >= 0 || token.indexOf('hat') >= 0) return 'sun';
    return classifierLayer(catKey, token, name);
  }
  return classifierLayer(catKey, token, name) || 'Other';
}

// ═══ Coverage model — essential layers per category × band ═══════════════
// The optimizer's matrix and the pack's missing-mandatory list both derive
// from this: base layers are always required; tiers add more as it gets
// colder. Weather overrides (rain/wind) are surface concerns applied on top.
var LAYER_SETS = {
  'Clothing': {
    anyOf: [],
    // Footwear + socks are ALWAYS required (sandals/liner socks when hot,
    // boots/merino when cold — the SUGGEST catalog picks by band). Headwear
    // (acc) too — a sun cap when warm, beanie/buff when cold. Thin gloves
    // from 8–12°C down; shell+static from 0–2°C.
    base: ['active', 'bottom', 'shoes', 'socks', 'acc'],
    tiers: [
      { at: 4, add: ['gloves'] },
      { at: 1, add: ['shell', 'static'] }
    ]
  },
  'Sleep': {
    anyOf: [],
    base: ['pad', 'bag'],
    tiers: [
      { at: 2, add: ['top', 'bottom'] },
      { at: 0, add: ['acc'] }
    ]
  },
  'Shelter': {
    anyOf: [['tent', 'tarp', 'bivy']],
    base: ['stakes'],
    tiers: [{ at: 1, add: ['ground'] }]
  },
  'Cook & Hydration': {
    anyOf: [],
    base: ['stove', 'cookware', 'filter', 'bottle'],
    tiers: [{ at: 1, add: ['winter-fuel'] }]
  },
  'Essentials': { anyOf: [], base: ['nav', 'first', 'light', 'sun', 'repair'], tiers: [] },
  'Companion': { anyOf: [], base: ['dog'], tiers: [{ at: 1, add: ['dog-sleep'] }] },
  'Other': { anyOf: [], base: ['Other'], tiers: [] }
};

function requiredLayers(catKey, tempKey) {
  var spec = LAYER_SETS[catKey] || { anyOf: [], base: [], tiers: [] };
  var idx = TEMP_IDX[tempKey] != null ? TEMP_IDX[tempKey] : 7;
  var req = spec.base.slice();
  for (var t = 0; t < spec.tiers.length; t++) {
    if (idx <= spec.tiers[t].at) req = req.concat(spec.tiers[t].add);
  }
  return { req: req, anyOf: spec.anyOf || [] };
}

// Declarative cardinality contract shared by the optimizer cards, pack
// summaries and Active Trip list. Every layer contributes one recommended
// item; the shelter group is one system across three alternative layer keys.
// Fuel and stove are separate layers, so winter fuel never competes with (or
// counts as) the single stove recommendation.
var LAYER_SELECTION_POLICY = {
  default: { maxPerLayer: 1 },
  alternativeGroups: [
    { id: 'shelter-system', category: 'Shelter', layers: ['tent', 'tarp', 'bivy'], maxTotal: 1 }
  ]
};

// Mode-specific category policy mirrored from strategyCategoryPolicy in the
// canonical fixture. Ultralight cooking is no-cook: stove + winter fuel leave
// coverage, and the cookware role resolves to one cold-soak container.
var STRATEGY_CATEGORY_POLICY = {
  ultralight: {
    'Cook & Hydration': {
      excludeLayers: ['stove', 'winter-fuel'],
      suggestionPicks: { cookware: ['suggest-cold-soak-jar'] }
    }
  }
};

// Trip SHAPE — the duration axis, beside mode × weather × activity.
//
// Temperature alone answers "what do I wear while moving", which is why a
// >18 °C hike resolved to sun cap + sun hoody + trail pants + socks +
// sandals and stopped there. A plan that spends a night out is a different
// question: the evening/dawn is colder than the walking band, so a static
// insulation layer belongs in the kit "just in case" even when the day is
// warm (user request). Ultralight is deliberately EXEMPT — the whole point
// of the mode is the lightest defensible kit, and its warm-band answer stays
// the day-hike one. A mode may exclude a role (Ultralight's no-cook cookware
// replacement); a shape only ADDS roles the temperature ladder left out.
var STRATEGY_SHAPE_POLICY = {
  overnight: {
    'Clothing': { addLayers: ['static'] }
  }
};

// Normalized trip shape. Every spelling a caller may carry maps onto the two
// answers the policy has: a day out, or a night away. Unknown / absent = 'day'
// (today's behaviour), so a caller that does not know the shape yet changes
// nothing.
function normTripShape(raw) {
  if (raw === true) return 'overnight';
  if (raw == null || raw === '') return 'day';
  var s = String(raw).toLowerCase().trim();
  if (s === 'overnight' || s === 'multi' || s === 'multiday' || s === 'multi-day'
      || s === 'night' || s === 'camping' || s === 'bivvy' || s === 'bivy') return 'overnight';
  var nights = Number(raw.nights != null ? raw.nights : raw);
  if (isFinite(nights) && nights > 0) return 'overnight';
  return 'day';
}

function strategyShapePolicy(shape, catKey) {
  var byShape = STRATEGY_SHAPE_POLICY[normTripShape(shape)];
  return (byShape && byShape[catKey]) || null;
}

function layerSelectionPolicy(catKey, layer) {
  var group = null;
  for (var i = 0; i < LAYER_SELECTION_POLICY.alternativeGroups.length; i++) {
    var candidate = LAYER_SELECTION_POLICY.alternativeGroups[i];
    if (candidate.category === catKey && candidate.layers.indexOf(layer) !== -1) {
      group = candidate.id;
      break;
    }
  }
  return { maxPerLayer: LAYER_SELECTION_POLICY.default.maxPerLayer, group: group };
}

// ═══ Weather + strategy plan — the SINGLE data fetch for both surfaces ══
// The Gear Optimizer's simulator and the Gear Pack's trip forecast both
// feed ONE canonical weather token, so the weather-adjusted requirement
// spec (and the suggestion catalog lookup) is IDENTICAL on both sides.
// normWeather accepts the simulator's own tokens ('clear'|'rain'|'wind'|
// 'snow'), loose condition strings, and a numeric rain % (the pack's
// forecast). The pack's cold+light-rain rule (>10% when the low is ≤ 8°C)
// is folded in here — it used to live only in the pack.
function weatherGearConfig() {
  try {
    return typeof window !== 'undefined' && window.WEATHER_GEAR_CONFIG ? window.WEATHER_GEAR_CONFIG : null;
  } catch (_) { return null; }
}

function weatherThreshold(path, fallback) {
  var cfg = weatherGearConfig();
  var value = cfg && cfg.thresholds;
  var parts = path.split('.');
  for (var i = 0; i < parts.length && value != null; i++) value = value[parts[i]];
  var numeric = Number(value);
  return value != null && value !== '' && Number.isFinite(numeric) ? numeric : fallback;
}

function normWeather(raw, tempLow) {
  if (raw == null || raw === '') return 'clear';
  // Structured forecast input lets the canonical weatherTriggers thresholds
  // feed strategy requirements. Text/simulator tokens remain supported.
  if (typeof raw === 'object') {
    var condition = normWeather(raw.condition || raw.conditions || '', tempLow);
    if (condition !== 'clear') return condition;
    var rainPct = Number(raw.rainPercent != null ? raw.rainPercent : raw.rain);
    var windKmh = Number(raw.windKmh != null ? raw.windKmh : raw.wind);
    if (Number.isFinite(rainPct) && rainPct >= weatherThreshold('rain.advisoryMinPercent', 20)) return 'rain';
    if (Number.isFinite(windKmh) && windKmh >= weatherThreshold('wind.advisoryMinKmh', 15)) return 'wind';
    return 'clear';
  }
  var s = String(raw).trim().toLowerCase();
  if (s === 'clear' || s === 'dry' || s === 'none' || s === 'sunny') return 'clear';
  if (s === 'rain' || s === 'snow' || s === 'wind') return s;
  if (s.indexOf('snow') !== -1 || s.indexOf('sleet') !== -1 || s.indexOf('blizzard') !== -1) return 'snow';
  if (s.indexOf('rain') !== -1 || s.indexOf('shower') !== -1 || s.indexOf('drizzle') !== -1 ||
      s.indexOf('storm') !== -1 || s.indexOf('wet') !== -1) return 'rain';
  if (s.indexOf('wind') !== -1) return 'wind';
  // Numeric input is a rain %. The advisory threshold comes from the
  // canonical weatherTriggers fixture when the build has injected it; the
  // cold + light-rain rule remains the pack's conservative refinement.
  var n = parseFloat(s);
  if (!isNaN(n)) {
    if (n >= weatherThreshold('rain.advisoryMinPercent', 20)) return 'rain';
    if (n > 10 && tempLow != null && Number(tempLow) <= 8) return 'rain';
    return 'clear';
  }
  return 'clear';
}

// Weather-adjusted requirement spec — the SAME function both surfaces call
// with the same canonical weather token (previously each hand-rolled its own
// override with subtly different triggers). rain/snow force the shell (+
// gloves + headwear at freezing-cold bands); wind forces the shell through
// mild bands. Non-Clothing categories are weather-independent (base spec).
function requiredLayersForBand(catKey, tempKey, weather) {
  var base = requiredLayers(catKey, tempKey);
  var req = base.req.slice();
  var w = normWeather(weather);
  var idx = TEMP_IDX[tempKey] != null ? TEMP_IDX[tempKey] : 7;
  if (catKey === 'Clothing') {
    if (w === 'rain' || w === 'snow') {
      if (req.indexOf('shell') === -1) req.push('shell');
      if (idx <= 2) {
        if (req.indexOf('gloves') === -1) req.push('gloves');
        if (req.indexOf('acc') === -1) req.push('acc');
      }
    } else if (w === 'wind') {
      // Wind protection is a weather requirement, not a temperature-tier
      // exception. A warm, exposed ridge can need a windbreaker just as much
      // as a cool valley; the user's weather choice is the trigger.
      if (req.indexOf('shell') === -1) req.push('shell');
    }
  }
  return { req: req, anyOf: base.anyOf || [] };
}

function strategyCategoryPolicy(mode, catKey) {
  var byMode = STRATEGY_CATEGORY_POLICY[String(mode || '').toLowerCase().trim()];
  return (byMode && byMode[catKey]) || null;
}

// Coverage projection for a strategy. The base weather-adjusted requirements
// stay canonical; a mode may remove roles it explicitly replaces (Ultralight
// replaces stove/fuel with cold-soak cookware), and the trip SHAPE may add
// the roles a night out needs beyond the temperature ladder (overnight adds
// one static insulation layer — never to Ultralight, never to a day trip).
function requiredLayersForMode(catKey, tempKey, weather, mode, shape) {
  var base = requiredLayersForBand(catKey, tempKey, weather);
  var m = String(mode || '').toLowerCase().trim();
  var policy = strategyCategoryPolicy(m, catKey);
  var req = base.req.slice();
  if (policy && policy.excludeLayers && policy.excludeLayers.length) {
    req = req.filter(function (layer) { return policy.excludeLayers.indexOf(layer) === -1; });
  }
  if (m !== 'ultralight') {
    var shapePolicy = strategyShapePolicy(shape, catKey);
    var add = shapePolicy && shapePolicy.addLayers;
    if (add && add.length) {
      for (var a = 0; a < add.length; a++) if (req.indexOf(add[a]) === -1) req.push(add[a]);
    }
  }
  return { req: req, anyOf: base.anyOf || [] };
}

// SUGGEST catalog entries matching a band × activity + strategy — the SAME
// lookup the optimizer cells and pack gap-fill consume. `strategies` keeps a
// no-cook entry out of Recommended; `shapes` keeps an entry that only a NIGHT
// out needs out of a day trip (both are additive filters; neither is required).
// suggestionPicks makes the mode replacement explicit and fixture-backed.
// Returns a fresh array.
function suggestMatchesShape(item, shape) {
  if (!item || !item.shapes || !item.shapes.length) return true;
  return item.shapes.indexOf(normTripShape(shape)) !== -1;
}

// Weather-scoped catalog entries stay out of ordinary temperature/activity
// projections. A caller that does not know the weather therefore keeps the
// historical catalog, while a live plan can ask for the exact condition pick.
function suggestMatchesWeather(item, weather) {
  if (!item || !item.weather || !item.weather.length) return true;
  if (weather == null || weather === '') return false;
  return item.weather.indexOf(normWeather(weather)) !== -1;
}

function suggestFor(catKey, tempKey, actKey, mode, shape, weather) {
  var list = SUGGEST[catKey] || [];
  var normalizedMode = String(mode || '').toLowerCase().trim();
  var policy = strategyCategoryPolicy(normalizedMode, catKey);
  var weatherToken = weather == null || weather === '' ? '' : normWeather(weather);
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (item.strategies && item.strategies.indexOf(normalizedMode) === -1) continue;
    // An omitted shape is 'day' (normTripShape's documented default), NOT
    // "apply no shape filter": skipping the check entirely let an
    // overnight-only entry (Light Fleece) into day projections and silently
    // added an item to every day-shaped surface.
    if (!suggestMatchesShape(item, shape)) continue;
    if (!suggestMatchesWeather(item, weather)) continue;
    // In wind, do not offer a generic rain shell beside the wind-specific
    // answer. The shell role is still satisfied by the user's own shell or by
    // the single wind-preferred catalog entry.
    if (weatherToken === 'wind' && item.layer === 'shell' && !item.preferWind) continue;
    if (policy) {
      if (policy.excludeLayers && policy.excludeLayers.indexOf(item.layer) !== -1) continue;
      var picks = policy.suggestionPicks && policy.suggestionPicks[item.layer];
      if (picks && picks.indexOf(item.id) === -1) continue;
    }
    if (matchForBandActivity(item, tempKey, actKey)) out.push(item);
  }
  return out;
}

// ═══ Strategy plan — the single entry point for mode × weather × activity ═
// Both the Gear Optimizer and the Gear Pack call this with the SAME three
// mode parameters ('manual' | 'recommended' | 'ultralight'), their weather
// context and the trip activity, and receive the SAME data back: the
// resolved canonical band/activity/weather tokens, the weather-adjusted
// requirement spec, and the band × activity suggestion set. Mode semantics
// (which of these render / get packed) are surface decisions; the DATA they
// decide over is now one source.
function strategyPlan(mode, opts) {
  opts = opts || {};
  var m = String(mode == null ? '' : mode).toLowerCase().trim();
  if (m !== 'manual' && m !== 'recommended' && m !== 'ultralight') m = 'recommended';
  var tempLow = opts.tempLow != null ? opts.tempLow : null;
  var tempHigh = opts.tempHigh != null ? opts.tempHigh : null;
  var tempKey = normTempKey(opts.tempKey != null ? opts.tempKey
    : bandForTemp(tempLow != null ? tempLow : (tempHigh != null ? tempHigh : 18)));
  var actKey = normActivityId(opts.activity || 'any');
  var shapeKey = normTripShape(opts.shape != null ? opts.shape : opts.tripStyle);
  var weather = normWeather(opts.weather != null ? opts.weather : (opts.rain != null ? opts.rain : ''), tempLow);
  var categories = {};
  var categoryKeys = ['Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
  for (var ci = 0; ci < categoryKeys.length; ci++) {
    var category = categoryKeys[ci];
    categories[category] = {
      required: requiredLayersForMode(category, tempKey, weather, m, shapeKey),
      suggestions: suggestFor(category, tempKey, actKey, m, shapeKey, weather)
    };
  }
  return {
    mode: m,
    bandKey: tempKey,
    actKey: actKey,
    shapeKey: shapeKey,
    weatherToken: weather,
    // Backward-compatible Clothing projections plus the complete category
    // plan used by cross-surface audits and future non-Clothing consumers.
    required: categories.Clothing.required,
    suggestions: categories.Clothing.suggestions,
    categories: categories
  };
}

// ═══ Best-for matcher — the shared recommendation engine ═════════════════
// Accepts either a mapped item ({ temp: [...], act: [...] }) or a raw closet
// item ({ bestForTemp, bestForActivity }) and matches it against a band +
// activity. 'any' on either axis matches everything; actKey 'any' also
// matches everything (no activity axis). Both surfaces call this with the
// SAME band + activity, so they recommend the SAME gear.
function splitMulti(v) {
  if (v == null) return ['any'];
  var s = String(v).trim();
  if (!s) return ['any'];
  return s.split(/[;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
}

function matchForBandActivity(item, tempKey, actKey) {
  if (!item) return false;
  var temps = Array.isArray(item.temp) ? item.temp : splitMulti(item.bestForTemp).map(normTempKey);
  var acts = Array.isArray(item.act) ? item.act : splitMulti(item.bestForActivity).map(normActivityId);
  var tOk = temps.indexOf('any') !== -1 || temps.indexOf(tempKey) !== -1;
  var aOk = actKey === 'any' || acts.indexOf('any') !== -1 || acts.indexOf(actKey) !== -1;
  return tOk && aOk;
}

// ═══ Shared strategy selection ═══════════════════════════════════════════
// Both the optimizer matrix and the Active Trip checklist consume this pure
// projection. It deliberately ignores packed/checked state: the caller's
// presence rules are a list concern, while this function decides only which
// matching closet candidates represent one layer in an auto strategy.
function selectStrategyItems(opts) {
  opts = opts || {};
  var mode = String(opts.mode || 'recommended').toLowerCase().trim();
  if (mode !== 'recommended' && mode !== 'ultralight') return [];
  var tempKey = normTempKey(opts.tempKey || bandForTemp(opts.temperature == null ? 18 : opts.temperature));
  var actKey = normActivityId(opts.activity || 'any');
  var list = Array.isArray(opts.closetItems) ? opts.closetItems : [];
  var enforceMatch = opts.matchBand !== false;
  var applyShelterStrategy = opts.applyShelterStrategy !== false;
  var groups = {};
  var order = [];
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    if (!item || (enforceMatch && !matchForBandActivity(item, tempKey, actKey))) continue;
    var catKey = item.category || item.cat || '';
    var layer = item.layer || layerFor(item, catKey);
    if (!layer) continue;
    // A layer is a role within a category, not a global role. This matters
    // for legacy non-canonical categories: Footwear and Backpack can both
    // map to a carry-like role but must remain independently selectable.
    var groupKey = catKey + '::' + layer;
    if (!groups[groupKey]) {
      groups[groupKey] = { catKey: catKey, layer: layer, items: [] };
      order.push(groupKey);
    }
    groups[groupKey].items.push(item);
  }

  function rank(item) {
    var temps = Array.isArray(item.temp) ? item.temp : splitMulti(item.bestForTemp).map(normTempKey);
    var acts = Array.isArray(item.act) ? item.act : splitMulti(item.bestForActivity).map(normActivityId);
    return (temps.indexOf('any') !== -1 ? 2 : 0) + (acts.indexOf('any') !== -1 ? 1 : 0);
  }
  function pick(items) {
    if (!items.length) return null;
    if (mode === 'ultralight') {
      return items.reduce(function (best, item) {
        return !best || wtNum(item) < wtNum(best) ? item : best;
      }, null);
    }
    return items.reduce(function (best, item) {
      if (!best) return item;
      var a = rank(item), b = rank(best);
      return a < b || (a === b && wtNum(item) < wtNum(best)) ? item : best;
    }, null);
  }

  var selected = [];
  // Recommended deliberately stays on the conventional Tent system. Bivy and
  // tarp are condition-specific alternatives reserved for Ultralight mode.
  var shelter = mode === 'recommended' ? 'tent'
    : tempKey === 'gt18' ? 'bivy'
    : (tempKey === 'range12_15' || tempKey === 'range15_18') ? 'tarp'
    : 'tent';
  for (var o = 0; o < order.length; o++) {
    var group = groups[order[o]];
    // Shelter systems are an anyOf group: a condition selects one system, not
    // every compatible system. Accessories (ground/footprint/stakes) remain
    // independent layers and are selected normally.
    if (applyShelterStrategy && group.catKey === 'Shelter' && (group.layer === 'tent' || group.layer === 'tarp' || group.layer === 'bivy')) {
      if (group.layer !== shelter) continue;
    }
    // Winter fuel is a cold-band role. An `any`/wildcard rating on the fuel
    // item describes the fuel's usability, not a reason to recommend it on a
    // warm trip; only the 0–2°C-and-colder coverage tiers admit this layer.
    if (group.catKey === 'Cook & Hydration' && group.layer === 'winter-fuel'
        && (TEMP_IDX[tempKey] == null || TEMP_IDX[tempKey] > 1)) continue;
    // The declarative policy owns cardinality. Both modes now recommend the
    // same best/lightest item for a role; only the ranking strategy and the
    // shelter-system condition differ.
    var policy = layerSelectionPolicy(group.catKey, group.layer);
    var remaining = group.items.slice();
    for (var c = 0; c < policy.maxPerLayer && remaining.length; c++) {
      var chosen = pick(remaining);
      if (!chosen) break;
      selected.push(chosen);
      remaining = remaining.filter(function (candidate) { return candidate !== chosen; });
    }
  }
  return selected;
}

// ═══ Expert recommendation catalog (gap-fill) ════════════════════════════
// Layers with no rated closet match fall back to these expert suggestions —
// same MUST/rec entries in the optimizer's cells and the pack's swap /
// missing rows. `must` = essential for the temperature (red), plain = rec.
var SUGGEST = {
  // Clothing gap-fill catalog — one suggestion per required layer × band ×
  // activity family, mirroring LAYER_SETS (base active+bottom+shoes+socks+acc
  // always — sandals + liner socks when hot, boots + merino when cold, sun
  // hat when hot, beanie/buff when cold; thin gloves from 8–12°C down;
  // shell+static from 0–2°C). `must` marks the layer as essential AT those
  // bands (red MUST badge). Generic picks are scoped to foot activities
  // (walk/hiking/running); cycling gets its own family — jersey, padded
  // shorts, cycling socks, stiff-soled shoes, fingerless/warm gloves,
  // windbreaker, cycling cap — at every band, never trail gear (user
  // reports: "trail sandals for cycling???", "do the same for socks pants
  // maillot etc"). Static insulation (parka/fleece) is activity-agnostic.
  'Clothing': [
    // active — cold merino base, mild windshirt, warm sun hoody (foot
    // activities); cycling jersey when hot, merino base when cold (cycling)
    { name: 'Merino Base Layer',    icon: '👕', layer: 'active', wt: '150 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['walk', 'hiking', 'running'], must: true },
    { name: 'Windshirt',            icon: '👕', layer: 'active', wt: '56 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['walk', 'hiking', 'running'] },
    { name: 'Sun Hoody',            icon: '👕', layer: 'active', wt: '180 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking', 'running'] },
    { name: 'Cycling Jersey',       icon: '🚴', layer: 'active', wt: '150 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'] },
    { name: 'Merino Cycling Base',  icon: '👕', layer: 'active', wt: '180 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['cycling'], must: true },
    // bottom — insulated deep cold, softshell mild, trail pants warm (foot
    // activities); padded cycling shorts/bibs when mild-hot, tights when cold
    // (cycling)
    { name: 'Insulated Pants',      icon: '👖', layer: 'bottom', wt: '120 g', temp: ['lt0', 'range0_2'], act: ['walk', 'hiking', 'running'], must: true },
    { name: 'Softshell Pants',      icon: '👖', layer: 'bottom', wt: '280 g', temp: ['range2_5', 'range5_8', 'range8_12'], act: ['walk', 'hiking', 'running'] },
    { name: 'Trail Pants / Shorts', icon: '🩳', layer: 'bottom', wt: '220 g', temp: ['range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking', 'running'] },
    { name: 'Padded Cycling Shorts', icon: '🩳', layer: 'bottom', wt: '230 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'] },
    { name: 'Cycling Tights',       icon: '👖', layer: 'bottom', wt: '320 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['cycling'], must: true },
    // shoes — ALWAYS required: boots/trail runners for the cold/mild bands,
    // sandals for the hot bands (foot activities). Cycling needs stiff-soled
    // shoes, NOT sandals (user report) — the cycling rows get their own pick
    // at every band.
    { name: 'Trail Running Shoes',  icon: '👟', layer: 'shoes',  wt: '520 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'], must: true },
    { name: 'Trail Sandals',        icon: '🩴', layer: 'shoes',  wt: '420 g', temp: ['range15_18', 'gt18'], act: ['walk', 'hiking', 'running'] },
    { name: 'Cycling Shoes',        icon: '👟', layer: 'shoes',  wt: '750 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'], must: true },
    // socks — ALWAYS required: merino for the cold/mild bands, liner socks
    // for the hot bands (foot activities); cycling socks at every band
    // (cycling)
    { name: 'Merino Wool Hiking Socks', icon: '🧦', layer: 'socks', wt: '60 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['walk', 'hiking', 'running'], must: true },
    { name: 'Ankle Liner Socks',        icon: '🧦', layer: 'socks', wt: '30 g', temp: ['range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking', 'running'] },
    { name: 'Cycling Socks',            icon: '🧦', layer: 'socks', wt: '40 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['cycling'], must: true },
    // shell — softshell deep cold, rain shell mild/wet (foot activities);
    // cycling windbreaker mild-hot, softshell deep cold (cycling)
    { name: 'Softshell',            icon: '🧥', layer: 'shell',  wt: '210 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['walk', 'hiking', 'running'], must: true },
    { name: 'Rain Shell',           icon: '🧥', layer: 'shell',  wt: '320 g', temp: ['range2_5', 'range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'] },
    { name: 'Windbreaker',          icon: '🌬️', layer: 'shell',  wt: '180 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking', 'running'], weather: ['wind'], preferWind: true },
    // `preferWind` (not `weather`) on the CYCLING windbreaker on purpose: it is
    // a long-standing catalog pick that must stay visible in an ordinary
    // weather-blind lookup — scoping it to wind deleted it from the
    // optimizer's clear-weather rail projection. `weather` means "only in
    // this weather"; `preferWind` means "this is the answer in wind".
    { name: 'Cycling Windbreaker',  icon: '🌬️', layer: 'shell',  wt: '180 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18'], act: ['cycling'], preferWind: true },
    { name: 'Cycling Softshell',    icon: '🧥', layer: 'shell',  wt: '300 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['cycling'], must: true },
    // static — down parka deep cold, fleece mild (activity-agnostic). The
    // mild/warm bands have NO static entry of their own: a day hike needs
    // none, and a column the ladder never asked for should stay empty. The
    // layer an OVERNIGHT plan carries at those bands is the shape-gated entry
    // below, so a night out can NAME the layer its requirement adds.
    { name: 'Down Parka',           icon: '🧥', layer: 'static', wt: '450 g', temp: ['lt0', 'range0_2'], act: ['any'], must: true },
    { name: 'Fleece / Grid Jacket', icon: '🧥', layer: 'static', wt: '250 g', temp: ['range2_5', 'range5_8', 'range8_12'], act: ['any'] },
    { name: 'Light Fleece / Grid Layer', icon: '🧥', layer: 'static', wt: '130 g', temp: ['range12_15', 'range15_18', 'gt18'], act: ['any'], strategies: ['recommended'], shapes: ['overnight'] },    // gloves — thin liners from 8–12°C down, warm mid-range, insulated
    // deep cold (thermal gloves are the only must); cycling gloves follow
    // the same tiers
    { name: 'Light Gloves / Liners', icon: '🧤', layer: 'gloves', wt: '35 g',  temp: ['range5_8', 'range8_12', 'range12_15'], act: ['walk', 'hiking', 'running'] },
    { name: 'Warm Gloves',           icon: '🧤', layer: 'gloves', wt: '65 g',  temp: ['range2_5', 'range5_8'], act: ['walk', 'hiking', 'running'] },
    { name: 'Thermal Gloves / Wind Mitts', icon: '🧤', layer: 'gloves', wt: '80 g',  temp: ['lt0', 'range0_2'], act: ['walk', 'hiking', 'running'], must: true },
    { name: 'Cycling Gloves',       icon: '🧤', layer: 'gloves', wt: '70 g',  temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12'], act: ['cycling'], must: true },
    // acc — ALWAYS required (headwear): sun hat when hot, buff/gaiter mid,
    // warm beanie deep cold (beanie is the only must); cycling cap when hot
    // (cycling)
    { name: 'Sun Hat / Cap',        icon: '🧢', layer: 'acc',    wt: '45 g',  temp: ['range12_15', 'range15_18', 'gt18'], act: ['walk', 'hiking', 'running'] },
    { name: 'Buff / Neck Gaiter',   icon: '🧣', layer: 'acc',    wt: '35 g',  temp: ['range2_5', 'range5_8', 'range8_12'], act: ['walk', 'hiking', 'running'] },
    { name: 'Warm Beanie',          icon: '🧢', layer: 'acc',    wt: '45 g',  temp: ['lt0', 'range0_2', 'range2_5'], act: ['walk', 'hiking', 'running'], must: true },
    { name: 'Cycling Cap',          icon: '🧢', layer: 'acc',    wt: '30 g',  temp: ['range12_15', 'range15_18', 'gt18'], act: ['cycling'] },
    { name: 'Camp Booties',         icon: '🧣', layer: 'acc',    wt: '45 g',  temp: ['lt0'], act: ['any'] }
  ],
  'Cook & Hydration': [
    { id: 'suggest-ul-stove', name: 'UL Canister Stove', icon: '🔥', layer: 'stove', wt: '180 g', temp: ['any'], act: ['any'] },
    { id: 'suggest-winter-gas', name: 'Winter Gas Mix', icon: '⛽', layer: 'winter-fuel', wt: '230 g', temp: ['lt0', 'range0_2'], act: ['any'], must: true, cold: true },
    { id: 'suggest-cold-soak-jar', name: 'Ultralight Cold Soak Container (500ml)', icon: '🥣', layer: 'cookware', wt: '40 g', temp: ['any'], act: ['any'], strategies: ['ultralight'], must: true },
    { name: 'UL Cook Pot + Pan',  icon: '🍲', layer: 'cookware', wt: '130 g', temp: ['any'], act: ['any'] },
    { name: 'Water Filter',       icon: '💧', layer: 'filter', wt: '90 g', temp: ['any'], act: ['any'] },
    { name: 'Collapsible Bottle', icon: '🧴', layer: 'bottle', wt: '60 g', temp: ['any'], act: ['any'] },
    { name: 'Freeze-Dried Meal',  icon: '🥣', layer: 'food', wt: '120 g', temp: ['any'], act: ['any'] }
  ],
  // Sleep is a temperature MATRIX category (pad + bag are ALWAYS required,
  // top/bottom join from 2–5°C down, acc below 0°C — see LAYER_SETS): the
  // catalog ships a pad + bag at EVERY band (the pad is the base-required
  // ground insulation — Xtherm for deep cold, a light pad for mild/warm,
  // user: "recommend a pad if applicable") plus sleep CLOTHING (merino top
  // + leggings when cold, a light sleep tee + shorts when warm, user:
  // "recommend some clothing").
  'Sleep': [
    { name: 'Xtherm Pad',      icon: '🛌', layer: 'pad', wt: '420 g', temp: ['lt0', 'range0_2'], act: ['any'], must: true },
    { name: 'Light Sleeping Pad', icon: '🛌', layer: 'pad', wt: '300 g', temp: ['range2_5', 'range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['any'], must: true },
    { name: 'Down Quilt',      icon: '😴', layer: 'bag', wt: '560 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['any'], must: true },
    { name: 'Summer Quilt',    icon: '😴', layer: 'bag', wt: '380 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['any'], must: true },
    { name: 'Merino Sleep Top', icon: '👕', layer: 'top', wt: '160 g', temp: ['lt0', 'range0_2'], act: ['any'] },
    { name: 'Light Sleep Tee',  icon: '👕', layer: 'top', wt: '110 g', temp: ['range5_8', 'range8_12', 'range12_15', 'range15_18', 'gt18'], act: ['any'] },
    { name: 'Sleep Leggings',   icon: '👖', layer: 'bottom', wt: '140 g', temp: ['lt0', 'range0_2'], act: ['any'] },
    { name: 'Sleep Shorts',     icon: '🩳', layer: 'bottom', wt: '90 g', temp: ['range12_15', 'range15_18', 'gt18'], act: ['any'] },
    { name: 'Sleep Mask / Earplugs', icon: '🎧', layer: 'acc', wt: '25 g', temp: ['any'], act: ['any'] }
  ],
  'Companion': [
    { name: 'Dog Booties',     icon: '🐾', layer: 'dog', wt: '48 g', temp: ['lt0', 'range0_2'], act: ['walk', 'hiking'], must: true },
    { name: 'Dog Fleece Jacket', icon: '🧥', layer: 'dog', wt: '220 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8'], act: ['walk', 'hiking'] },
    { name: 'Dog Collapsible Bowl', icon: '🥣', layer: 'dog', wt: '35 g', temp: ['any'], act: ['any'] },
    { name: 'Dog Pack / Carry', icon: '🎒', layer: 'dog', wt: '280 g', temp: ['any'], act: ['walk', 'hiking'] },
    { name: 'Dog Sleeping Pad', icon: '🛌', layer: 'dog-sleep', wt: '180 g', temp: ['any'], act: ['any'] },
    { name: 'Dog Blanket',     icon: '🧣', layer: 'dog-sleep', wt: '160 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['any'] }
  ],
  // Shelter suggestions are CONDITION-ALTERNATIVE, not cumulative: a trip
  // uses one primary sleep system. Recommended keeps the conventional Tent;
  // Ultralight uses a Bivy for hot trips, a Tarp for mid-hot trips, and the
  // Tent for cooler trips. The remaining shelter accessories stay available at
  // every band.
  'Shelter': [
    { name: 'UL Trekking Pole Tent', icon: '⛺', layer: 'tent', wt: '980 g', temp: ['lt0', 'range0_2', 'range2_5', 'range5_8', 'range8_12'], act: ['any'], must: true },
    { name: 'Flat Tarp',        icon: '🎪', layer: 'tarp', wt: '280 g', temp: ['range12_15', 'range15_18'], act: ['any'] },
    { name: 'Bivy Sack',        icon: '🛏️', layer: 'bivy', wt: '310 g', temp: ['gt18'], act: ['any'] },
    { name: 'Groundsheet',      icon: '🧶', layer: 'ground', wt: '120 g', temp: ['any'], act: ['any'] },
    { name: 'Tent Footprint',   icon: '🪢', layer: 'foot', wt: '150 g', temp: ['any'], act: ['any'] },
    { name: 'Titanium Stakes',  icon: '📌', layer: 'stakes', wt: '60 g', temp: ['any'], act: ['any'] }
  ],
  'Essentials': [
    { name: 'Backpack',        icon: '🎒', layer: 'carry', wt: '1100 g', temp: ['any'], act: ['any'] },
    { name: 'Map & Compass',    icon: '🧭', layer: 'nav', wt: '85 g', temp: ['any'], act: ['any'], must: true },
    { name: 'First Aid Kit',    icon: '⛑️', layer: 'first', wt: '120 g', temp: ['any'], act: ['any'], must: true },
    { name: 'Headlamp',         icon: '🔦', layer: 'light', wt: '60 g', temp: ['any'], act: ['any'] },
    { name: 'Repair Kit / Tape', icon: '🩹', layer: 'repair', wt: '45 g', temp: ['any'], act: ['any'] },
    { name: 'Sunscreen',        icon: '🕶️', layer: 'sun', wt: '50 g', temp: ['any'], act: ['any'] }
  ],
  'Other': [
    { name: 'Multi-tool',       icon: '🧰', layer: 'Other', wt: '110 g', temp: ['any'], act: ['any'] },
    { name: 'Pack Liner',       icon: '🛍️', layer: 'Other', wt: '60 g', temp: ['any'], act: ['any'] }
  ]
};

var GearKit = {
  esc: esc,
  escAttr: escAttr,
  TEMPS: TEMPS,
  TEMP_IDX: TEMP_IDX,
  TEMP_KEY_NORM: TEMP_KEY_NORM,
  TEMP_TOKEN_BY_KEY: TEMP_TOKEN_BY_KEY,
  TEMP_LEGACY: TEMP_LEGACY,
  normTempKey: normTempKey,
  tempByKey: tempByKey,
  tempGradient: tempGradient,
  bandForTemp: bandForTemp,
  tempColorForDisplay: tempColorForDisplay,
  normWeather: normWeather,
  requiredLayersForBand: requiredLayersForBand,
  requiredLayersForMode: requiredLayersForMode,
  STRATEGY_CATEGORY_POLICY: STRATEGY_CATEGORY_POLICY,
  suggestFor: suggestFor,
  strategyPlan: strategyPlan,
  normTripShape: normTripShape,
  suggestMatchesShape: suggestMatchesShape,
  ACT_BASE_ICONS: ACT_BASE_ICONS,
  ACT_BASE_CLS: ACT_BASE_CLS,
  ACT_ID_LABELS: ACT_ID_LABELS,
  ACT_BASE_COLORS: ACT_BASE_COLORS,
  ACT_SUB_LABELS: ACT_SUB_LABELS,
  ACT_DESCRIPTIONS: ACT_DESCRIPTIONS,
  ACT_ID_NORM: ACT_ID_NORM,
  ACT_TOKEN_BY_KEY: ACT_TOKEN_BY_KEY,
  normActivityId: normActivityId,
  actDisplay: actDisplay,
  actMeta: actMeta,
  actLabels: actLabels,
  anyLabel: anyLabel,
  tempBadgeLabel: tempBadgeLabel,
  actBadgeLabel: actBadgeLabel,
  wtNum: wtNum,
  wtLabel: wtLabel,
  fmtWt: fmtWt,
  KIT_CATS: KIT_CATS,
  isKit: isKit,
  layerFor: layerFor,
  LAYER_CLASSIFIER: LAYER_CLASSIFIER,
  LAYER_SETS: LAYER_SETS,
  LAYER_SELECTION_POLICY: LAYER_SELECTION_POLICY,
  layerSelectionPolicy: layerSelectionPolicy,
  strategyCategoryPolicy: strategyCategoryPolicy,
  requiredLayers: requiredLayers,
  splitMulti: splitMulti,
  matchForBandActivity: matchForBandActivity,
  selectStrategyItems: selectStrategyItems,
  SUGGEST: SUGGEST
};

if (typeof window !== 'undefined') {
  window.GearKit = GearKit;
}

export { GearKit };
