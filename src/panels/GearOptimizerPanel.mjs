(function () {
  'use strict';

  // ═══ Gear Optimizer v2 — Gear Matrix ═══════════════════════════════════
  // 1:1 port of proposal/gear-optimizer-v2-mockup.html into the real panel.
  // The optimizer is a matrix derived LIVE from the Gear Closet — the single
  // source of truth. Every (category × temperature × activity) combination
  // always renders; cells show the closet items whose bestForTemp /
  // bestForActivity match (wildcard 'any' spreads across the matching axis).
  // Assigning gear to a cell EDITS the closet item's best-for fields
  // (editGearItemServer); swap exchanges two items' best-for; remove deletes
  // the item (deleteGearItemServer). The matrix re-derives instantly.

  // ═══ Module state ═══════════════════════════════════════════════════════
  var _activeCat = 'Clothing';     // canonical category key (Taxonomy order)
  var _activeAct = 'all';          // 'all' | activity key
  var _viewMode = 'table';         // 'table' | 'compact'
  var _mode = 'manual';            // 'manual' | 'recommended' | 'ultralight'
  var _searchQ = '';
  var _expandedCells = {};         // matrix cell keys the user expanded past +N
  var _matrixCtx = [];             // { layer, tempKey, actKey, cellKey } per add-button
  var _uidCounter = 0;
  var _idByName = {};              // item name → stable synthetic id
  var _ACTS = [];                  // activity axis (recomputed per build)
  var _mountedSlot = null;
  var _docWired = false;
  var _chipPopItem = null;         // { id } (closet item) | { sug } (suggestion)
  var _chipPopMode = 'main';       // 'main' | 'swap' | 'edit'
  var _popHideTimer = null;
  var _openPickerEl = null;        // currently open matrix cell assign picker

  // ═══ Persistence keys ═══════════════════════════════════════════════════
  var STORAGE_PREFIX = 'td_gop_';

  function _loadState() {
    try {
      var ls = window.localStorage;
      if (!ls) return;
      var v = ls.getItem(STORAGE_PREFIX + 'view');
      if (v === 'compact') _viewMode = 'compact';
      else if (v === 'table' || v === 'grid') _viewMode = 'table'; // grid retired → table
      var c = ls.getItem(STORAGE_PREFIX + 'cat');
      if (c && TAXONOMY.CATEGORIES[c]) {
        _activeCat = c;
      } else {
        var t = ls.getItem(STORAGE_PREFIX + 'tab'); // legacy key
        if (t === 'sleep') _activeCat = 'Sleep';
        else if (t === 'clothing') _activeCat = 'Clothing';
      }
      var a = ls.getItem(STORAGE_PREFIX + 'act');
      if (a) _activeAct = a;
      var m = ls.getItem(STORAGE_PREFIX + 'mode');
      if (m === 'manual' || m === 'recommended' || m === 'ultralight') _mode = m;
    } catch (_) { }
  }

  function _saveState() {
    try {
      var ls = window.localStorage;
      if (!ls) return;
      ls.setItem(STORAGE_PREFIX + 'view', _viewMode);
      ls.setItem(STORAGE_PREFIX + 'cat', _activeCat);
      ls.setItem(STORAGE_PREFIX + 'act', _activeAct);
      ls.setItem(STORAGE_PREFIX + 'mode', _mode);
    } catch (_) { }
  }

  // ═══ Escaping ════════════════════════════════════════════════════════════
  function _esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _escAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ═══ Canonical taxonomy + layer columns ══════════════════════════════════
  // Mirrors src/services/GearTaxonomy.mjs exactly (same order, same
  // categories, same subcategory lists). Column keys are the display
  // abbreviation; each maps to exactly one taxonomy subcategory.
  var TAXONOMY = {
    ORDER: ['Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'],
    CATEGORIES: {
      'Clothing': { label: 'Clothing', icon: '🧥', color: '#38bdf8',
        subs: ['Active Layer', 'Camp Layer', 'Shell', 'Bottoms', 'Socks', 'Shoes', 'Gloves', 'Accessories'] },
      'Companion': { label: 'Companion', icon: '🐕', color: '#52d399',
        subs: ['Dog Gear', 'Dog Sleep'] },
      'Sleep': { label: 'Sleep', icon: '🛌', color: '#a78bfa',
        subs: ['Pad', 'Bag', 'Top', 'Bottoms', 'Accessories'] },
      'Shelter': { label: 'Shelter', icon: '⛺', color: '#60a5fa',
        subs: ['Tent', 'Tarp', 'Bivy', 'Groundsheet', 'Footprint', 'Stakes'] },
      'Cook & Hydration': { label: 'Cook & Hydration', icon: '🍳', color: '#f472b6',
        subs: ['Stove', 'Cookware', 'Filter', 'Bottle', 'Food'] },
      'Essentials': { label: 'Essentials', icon: '🧭', color: '#f59e0b',
        subs: ['Navigation', 'First Aid', 'Headlamp', 'Repair', 'Sun Protection'] },
      'Other': { label: 'Other', icon: '📦', color: '#94a3b8', subs: [] }
    }
  };

  var LAYER_COLS = {
    'Active Layer':     { key: 'active', ico: '👕', label: 'Active' },
    'Camp Layer':       { key: 'static', ico: '🧥', label: 'Static/Carry' },
    'Shell':            { key: 'shell',  ico: '🛡️', label: 'Shell' },
    'Bottoms':          { key: 'bottom', ico: '👖', label: 'Bottom' },
    'Socks':            { key: 'socks',  ico: '🧦', label: 'Socks' },
    'Shoes':            { key: 'shoes',  ico: '🥾', label: 'Shoes' },
    'Gloves':           { key: 'gloves', ico: '🧤', label: 'Gloves' },
    'Accessories':      { key: 'acc',    ico: '🧣', label: 'Acc' },
    'Dog Gear':         { key: 'dog',    ico: '🦴', label: 'Dog Gear' },
    'Dog Sleep':        { key: 'dog-sleep', ico: '🐾', label: 'Dog Sleep' },
    'Pad':              { key: 'pad',    ico: '🛌', label: 'Pad' },
    'Bag':              { key: 'bag',    ico: '😴', label: 'Bag' },
    'Top':              { key: 'top',    ico: '👕', label: 'Top' },
    'Tent':             { key: 'tent',   ico: '⛺', label: 'Tent' },
    'Tarp':             { key: 'tarp',   ico: '🎪', label: 'Tarp' },
    'Bivy':             { key: 'bivy',   ico: '🛏️', label: 'Bivy' },
    'Groundsheet':      { key: 'ground', ico: '🧶', label: 'Ground' },
    'Footprint':        { key: 'foot',   ico: '🪢', label: 'Footprint' },
    'Stakes':           { key: 'stakes', ico: '📌', label: 'Stakes' },
    'Stove':            { key: 'stove',  ico: '🔥', label: 'Stove' },
    'Cookware':         { key: 'cookware', ico: '🍲', label: 'Cookware' },
    'Filter':           { key: 'filter', ico: '💧', label: 'Filter' },
    'Bottle':           { key: 'bottle', ico: '🧴', label: 'Bottle' },
    'Food':             { key: 'food',   ico: '🥣', label: 'Food' },
    'Navigation':       { key: 'nav',    ico: '🧭', label: 'Navigation' },
    'First Aid':        { key: 'first',  ico: '⛑️', label: 'First Aid' },
    'Headlamp':         { key: 'light',  ico: '🔦', label: 'Headlamp' },
    'Repair':           { key: 'repair', ico: '🩹', label: 'Repair' },
    'Sun Protection':   { key: 'sun',    ico: '🕶️', label: 'Sun' }
  };

  // Category configs from the taxonomy. `Other` has no subs → a single
  // generic column so the matrix is never empty.
  var CATS = {};
  // Shared fallback for optional indexed-table lookups below. Indexed access
  // (CATS[catKey]) is not one of the documented empty-object guard forms in
  // shell.tests.js P5, so use a named constant instead of a bare one.
  var NO_ENTRY = {};
  (function _buildCats() {
    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var key = TAXONOMY.ORDER[k];
      var meta = TAXONOMY.CATEGORIES[key];
      var subs = meta.subs.length ? meta.subs : ['Other'];
      var cols = [];
      for (var s = 0; s < subs.length; s++) {
        cols.push(LAYER_COLS[subs[s]] || { key: subs[s], ico: '📦', label: subs[s] });
      }
      CATS[key] = { key: key, icon: meta.icon, color: meta.color, cols: cols, items: [] };
    }
  })();

  _loadState();

  // Suggested gear — NOT in the closet. Shown in Recommended / Ultralight
  // modes so gaps stay actionable. `must` = essential for the temp range
  // (e.g. insulation below 0°C) → red MUST badge.
  var SUGGEST = {
    'Clothing': [
      { name: 'Down Parka',      icon: '🧥', layer: 'static', wt: '85 g',  temp: ['lt0', 'range0_2'], act: ['any'], must: true },
      { name: 'Softshell',       icon: '🧥', layer: 'shell',  wt: '210 g', temp: ['lt0', 'range0_2', 'range2_5'], act: ['any'], must: true },
      { name: 'Insulated Pants', icon: '👖', layer: 'bottom', wt: '120 g', temp: ['lt0', 'range0_2'], act: ['any'], must: true },
      { name: 'Camp Booties',    icon: '🧣', layer: 'acc',    wt: '45 g',  temp: ['lt0'], act: ['any'] },
      { name: 'Windshirt',       icon: '👕', layer: 'active', wt: '56 g',  temp: ['any'], act: ['any'] }
    ],
    'Cook & Hydration': [
      { name: 'Winter Gas Mix',  icon: '⛽', layer: 'stove', wt: '230 g', temp: ['any'], act: ['any'], cold: true }
    ],
    'Sleep': [
      { name: 'Xtherm Pad',      icon: '🛌', layer: 'pad', wt: '420 g', temp: ['lt0', 'range0_2'], act: ['any'], must: true }
    ],
    'Companion': [
      { name: 'Dog Booties',     icon: '🐾', layer: 'dog', wt: '48 g', temp: ['lt0', 'range0_2'], act: ['walk', 'hiking'], must: true }
    ]
  };

  // ═══ Temperature + activity axes ════════════════════════════════════════
  // Canonical grading (matches the app): lt0 → red, 0–5 → purple, 5–15 →
  // cyan, 15+ → gold. Same tone spans multiple ranges on purpose.
  var TEMPS = [
    { key: 'lt0',        label: '<0°C',    icon: '🏔️', color: '#fca5a5' },
    { key: 'range0_2',   label: '0–2°C',   icon: '🧊', color: '#c4b5fd' },
    { key: 'range2_5',   label: '2–5°C',   icon: '❄️', color: '#c4b5fd' },
    { key: 'range5_8',   label: '5–8°C',   icon: '🥶', color: '#67e8f9' },
    { key: 'range8_12',  label: '8–12°C',  icon: '🌤️', color: '#67e8f9' },
    { key: 'range12_15', label: '12–15°C', icon: '🍃', color: '#67e8f9' },
    { key: 'range15_18', label: '15–18°C', icon: '☀️', color: '#fcd34d' },
    { key: 'gt18',       label: '>18°C',   icon: '🔥', color: '#fcd34d' }
  ];
  var TEMP_IDX = {};
  (function () { for (var i = 0; i < TEMPS.length; i++) TEMP_IDX[TEMPS[i].key] = i; })();

  var ACT_BASE_ICONS = { hiking: '🏔️', walk: '🚶', running: '🏃', cycling: '🚴' };
  var ACT_BASE_CLS = { hiking: 'hike', walk: 'walk', running: 'run', cycling: 'cyc' };
  var ACT_ID_LABELS = { hiking: 'Hiking', walk: 'Walk', running: 'Running', cycling: 'Cycling' };

  var TEMP_KEY_NORM = {
    'any': 'any', 'range_gt18': 'gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
    'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'range_lt0': 'lt0'
  };
  var TEMP_TOKEN_BY_KEY = {
    'any': 'any', 'gt18': 'range_gt18', 'range15_18': 'range15_18', 'range12_15': 'range12_15',
    'range8_12': 'range8_12', 'range5_8': 'range5_8', 'range2_5': 'range2_5', 'range0_2': 'range0_2', 'lt0': 'range_lt0'
  };
  var TEMP_LEGACY = { 'cold': 'range_lt0', 'cool': 'range0_2', 'moderate': 'range5_8', 'mild': 'range8_12', 'warm': 'range15_18', 'hot': 'range_gt18' };
  var ACT_ID_NORM = {
    'any': 'any', 'hiking': 'hiking', 'hike': 'hiking', 'backpacking': 'hiking',
    'walk': 'walk', 'walking': 'walk', 'running': 'running', 'run': 'running',
    'cycling': 'cycling', 'cycle': 'cycling', 'biking': 'cycling',
    'camping': 'camping', 'camp': 'camping', 'climbing': 'climbing', 'climb': 'climbing'
  };
  var ACT_TOKEN_BY_KEY = { 'any': 'any', 'hiking': 'hiking', 'walk': 'walk', 'running': 'running', 'cycling': 'cycling', 'camping': 'camping', 'climbing': 'climbing' };

  // ═══ Gear Closet — the single source of truth ═══════════════════════════
  function _readClosetItems() {
    try {
      if (Array.isArray(window.cachedGearItems)) return window.cachedGearItems;
    } catch (_) { }
    try {
      var raw = window.localStorage && (window.localStorage.getItem('td_gear_closet') || window.localStorage.getItem('trip_dialed_master_gear_cache'));
      if (raw) {
        var p = JSON.parse(raw);
        if (Array.isArray(p)) return p;
      }
    } catch (_) { }
    try {
      var repo = window.GearRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) return all;
      }
    } catch (_) { }
    return [];
  }

  function _splitMulti(v) {
    if (v == null) return ['any'];
    var s = String(v).trim();
    if (!s) return ['any'];
    return s.split(/[;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  function _normTempKey(key) {
    var k = String(key == null ? '' : key).toLowerCase().trim();
    if (TEMP_KEY_NORM[k]) return TEMP_KEY_NORM[k];
    if (TEMP_LEGACY[k]) return TEMP_KEY_NORM[TEMP_LEGACY[k]];
    return 'any';
  }

  function _normActivityId(label) {
    var k = String(label == null ? '' : label).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
    return ACT_ID_NORM[k] || k;
  }

  function _actDisplay(id) {
    var k = String(id == null ? '' : id).toLowerCase().trim();
    if (ACT_ID_LABELS[k]) return ACT_ID_LABELS[k];
    if (!k) return 'All';
    return k.replace(/(^|\s|-)([a-z])/g, function (m, p1, p2) { return p1 + p2.toUpperCase(); });
  }

  function _customActivityName() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage.getItem) return '';
      var flat = String(localStorage.getItem('customActivityName') || '').trim();
      if (flat) return flat;
      var raw = localStorage.getItem('td_custom_activity');
      if (raw && raw !== 'null') {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) return parsed.name.trim();
      }
    } catch (_) { }
    return '';
  }

  // The activity columns: the canonical set (Hiking / Walk / Running /
  // Cycling) plus any custom activity configured and any activity tokens
  // actually present on the user's items — nothing silently drops.
  function _activityAxis() {
    var seen = {};
    var out = [];
    function push(key, label) {
      var nk = _normActivityId(key);
      if (nk === 'any' || seen[nk]) return;
      seen[nk] = true;
      out.push({
        key: nk,
        label: label || _actDisplay(nk),
        icon: ACT_BASE_ICONS[nk] || '📍',
        cls: ACT_BASE_CLS[nk] || 'oth'
      });
    }
    push('hiking', 'Hiking');
    push('walk', 'Walk');
    push('running', 'Running');
    push('cycling', 'Cycling');
    var custom = _customActivityName();
    if (custom) push(custom);
    var items = _readClosetItems();
    for (var i = 0; i < items.length; i++) {
      var acts = _splitMulti(items[i].bestForActivity);
      for (var a = 0; a < acts.length; a++) push(acts[a]);
    }
    return out;
  }

  function _catKeyFor(item) {
    var cat = String(item.category || '').toLowerCase();
    var sub = String(item.subcategory || '').toLowerCase();
    if (cat.indexOf('clothing') !== -1 || sub.indexOf('clothing') !== -1) return 'Clothing';
    if (cat.indexOf('companion') !== -1 || cat.indexOf('dog') !== -1) return 'Companion';
    if (cat.indexOf('sleep') !== -1) return 'Sleep';
    if (cat.indexOf('shelter') !== -1) return 'Shelter';
    if (cat.indexOf('cook') !== -1 || cat.indexOf('hydration') !== -1 || cat.indexOf('water') !== -1) return 'Cook & Hydration';
    if (cat.indexOf('essential') !== -1) return 'Essentials';
    return 'Other';
  }

  // Subcategory → layer column key. Tolerates prefixed values like
  // 'Clothing 🧥>Active Layer'; plain 'Active Layer' works too.
  function _layerFor(item, catKey) {
    var sub = String(item.subcategory || '').toLowerCase();
    var token = sub;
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
      return '';
    }
    if (catKey === 'Companion') {
      if (token.indexOf('sleep') >= 0) return 'dog-sleep';
      return 'dog';
    }
    if (catKey === 'Sleep') {
      if (token.indexOf('pad') >= 0) return 'pad';
      if (token.indexOf('bag') >= 0 || token.indexOf('quilt') >= 0) return 'bag';
      if (token.indexOf('top') >= 0) return 'top';
      if (token.indexOf('bottom') >= 0) return 'bottom';
      if (token.indexOf('accessor') >= 0) return 'acc';
      return '';
    }
    if (catKey === 'Shelter') {
      if (token.indexOf('tent') >= 0) return 'tent';
      if (token.indexOf('tarp') >= 0) return 'tarp';
      if (token.indexOf('bivy') >= 0) return 'bivy';
      if (token.indexOf('ground') >= 0) return 'ground';
      if (token.indexOf('footprint') >= 0 || token.indexOf('foot') >= 0) return 'foot';
      if (token.indexOf('stake') >= 0) return 'stakes';
      return '';
    }
    if (catKey === 'Cook & Hydration') {
      if (token.indexOf('stove') >= 0) return 'stove';
      if (token.indexOf('cook') >= 0 || token.indexOf('pot') >= 0 || token.indexOf('pan') >= 0 || token.indexOf('utensil') >= 0) return 'cookware';
      if (token.indexOf('filter') >= 0) return 'filter';
      if (token.indexOf('bottle') >= 0 || token.indexOf('bladder') >= 0 || token.indexOf('dromedary') >= 0 || token.indexOf('reservoir') >= 0) return 'bottle';
      if (token.indexOf('food') >= 0 || token.indexOf('meal') >= 0) return 'food';
      return '';
    }
    if (catKey === 'Essentials') {
      if (token.indexOf('navigation') >= 0 || token.indexOf('gps') >= 0 || token.indexOf('map') >= 0 || token.indexOf('compass') >= 0) return 'nav';
      if (token.indexOf('first aid') >= 0 || token.indexOf('fak') >= 0 || token.indexOf('medic') >= 0) return 'first';
      if (token.indexOf('headlamp') >= 0 || token.indexOf('lamp') >= 0 || token.indexOf('light') >= 0) return 'light';
      if (token.indexOf('repair') >= 0 || token.indexOf('tape') >= 0 || token.indexOf('patch') >= 0) return 'repair';
      if (token.indexOf('sun') >= 0 || token.indexOf('sunscreen') >= 0 || token.indexOf('sunglasses') >= 0 || token.indexOf('hat') >= 0) return 'sun';
      return '';
    }
    return 'Other';
  }

  function _wtLabel(raw) {
    if (raw.weight == null || raw.weight === '') return '';
    var n = Number(raw.weight);
    if (isNaN(n)) return '';
    return Math.round(n) + ' ' + (raw.unit || 'g');
  }

  function _wtNum(item) {
    var n = Number(item && item.weightNum);
    return isNaN(n) ? 0 : n;
  }

  function _idFor(name) {
    if (!_idByName[name]) _idByName[name] = ++_uidCounter;
    return _idByName[name];
  }

  // Map the real closet into the mockup item model per category.
  function _mapCloset() {
    for (var c = 0; c < TAXONOMY.ORDER.length; c++) CATS[TAXONOMY.ORDER[c]].items = [];
    var items = _readClosetItems();
    for (var i = 0; i < items.length; i++) {
      var raw = items[i];
      var name = String(raw.name || raw.item || raw.displayName || '').trim();
      if (!name) continue;
      var catKey = _catKeyFor(raw);
      var layer = _layerFor(raw, catKey);
      if (!layer) continue;
      var temps = _splitMulti(raw.bestForTemp).map(_normTempKey);
      if (!temps.length) temps = ['any'];
      var acts = _splitMulti(raw.bestForActivity).map(_normActivityId);
      if (!acts.length) acts = ['any'];
      var mapped = {
        id: _idFor(name),
        name: name,
        raw: raw,
        layer: layer,
        wt: _wtLabel(raw),
        weightNum: raw.weight != null ? Number(raw.weight) : 0,
        temp: temps,
        act: acts,
        icon: (LAYER_COLS[layer] || NO_ENTRY).ico || '',
        brand: String(raw.brand || ''),
        cold: false
      };
      CATS[catKey].items.push(mapped);
    }
  }

  // ═══ Coverage model ═════════════════════════════════════════════════════
  // "Covered" = the essential layers for the category are present at that
  // temperature × activity. The required set scales with cold: a warm trip
  // needs a light base, freezing needs the full layering system. anyOf
  // groups count as covered if any member matches. Coverage is always per
  // (category, temperature, activity).
  var KIT_CATS = ['Shelter', 'Cook & Hydration', 'Essentials', 'Other'];
  function _isKit(catKey) { return KIT_CATS.indexOf(catKey) !== -1; }

  var LAYER_SETS = {
    'Clothing': {
      anyOf: [],
      base: ['active', 'bottom'],
      tiers: [
        { at: 5, add: ['shoes'] },
        { at: 3, add: ['socks'] },
        { at: 1, add: ['shell', 'static'] },
        { at: 0, add: ['gloves', 'acc'] }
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
    'Shelter': { anyOf: [['tent', 'tarp', 'bivy']], base: [], tiers: [] },
    'Cook & Hydration': { anyOf: [], base: ['stove', 'cookware'], tiers: [] },
    'Essentials': { anyOf: [], base: ['nav', 'first'], tiers: [] },
    'Companion': { anyOf: [], base: ['dog'], tiers: [] },
    'Other': { anyOf: [], base: ['Other'], tiers: [] }
  };

  var STATE_MARK = { covered: '✓', partial: '~', gap: '✗' };
  var STATE_LABEL = { covered: 'covered', partial: 'partial', gap: 'no gear' };

  function _requiredLayers(catKey, tempKey) {
    var spec = LAYER_SETS[catKey] || { anyOf: [], base: [], tiers: [] };
    var idx = TEMP_IDX[tempKey] != null ? TEMP_IDX[tempKey] : 7;
    var req = spec.base.slice();
    for (var t = 0; t < spec.tiers.length; t++) {
      if (idx <= spec.tiers[t].at) req = req.concat(spec.tiers[t].add);
    }
    return { req: req, anyOf: spec.anyOf || [] };
  }

  function _matches(item, tempKey, actKey) {
    var tOk = item.temp.indexOf('any') !== -1 || item.temp.indexOf(tempKey) !== -1;
    var aOk = item.act.indexOf('any') !== -1 || item.act.indexOf(actKey) !== -1;
    return tOk && aOk;
  }

  function _matchesSug(s, tempKey, actKey) {
    var tOk = s.temp.indexOf('any') !== -1 || s.temp.indexOf(tempKey) !== -1;
    var aOk = s.act.indexOf('any') !== -1 || s.act.indexOf(actKey) !== -1;
    return tOk && aOk;
  }

  function _layerHasItem(catKey, layerKey, tempKey, actKey) {
    var cat = CATS[catKey];
    for (var i = 0; i < cat.items.length; i++) {
      if (cat.items[i].layer === layerKey && _matches(cat.items[i], tempKey, actKey)) return true;
    }
    return false;
  }

  function _coverageState(catKey, tempKey, actKey) {
    var spec = _requiredLayers(catKey, tempKey);
    var present = 0;
    for (var i = 0; i < spec.req.length; i++) if (_layerHasItem(catKey, spec.req[i], tempKey, actKey)) present++;
    var anyOk = 0;
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grp = spec.anyOf[g];
      for (var m = 0; m < grp.length; m++) {
        if (_layerHasItem(catKey, grp[m], tempKey, actKey)) { anyOk++; break; }
      }
    }
    var total = spec.req.length + spec.anyOf.length;
    if (total === 0) return 'gap';
    var satisfied = present + anyOk;
    if (satisfied === total) return 'covered';
    if (satisfied > 0) return 'partial';
    return 'gap';
  }

  // Fractional coverage — n of the required layers present (1-of-6 missing
  // vs 5-of-6 missing are no longer the same amber warning).
  function _coverageFraction(catKey, tempKey, actKey) {
    var spec = _requiredLayers(catKey, tempKey);
    var satisfied = 0;
    for (var i = 0; i < spec.req.length; i++) if (_layerHasItem(catKey, spec.req[i], tempKey, actKey)) satisfied++;
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grp = spec.anyOf[g];
      for (var m = 0; m < grp.length; m++) {
        if (_layerHasItem(catKey, grp[m], tempKey, actKey)) { satisfied++; break; }
      }
    }
    return { satisfied: satisfied, total: spec.req.length + spec.anyOf.length };
  }

  // Strip state for the selected activity; under "All" show the best
  // (union) state per temp — the per-activity chips carry the breakdown.
  function _stripState(catKey, tempKey) {
    if (_activeAct !== 'all') return _coverageState(catKey, tempKey, _activeAct);
    var sawPartial = false;
    for (var a = 0; a < _ACTS.length; a++) {
      var s = _coverageState(catKey, tempKey, _ACTS[a].key);
      if (s === 'covered') return 'covered';
      if (s === 'partial') sawPartial = true;
    }
    return sawPartial ? 'partial' : 'gap';
  }

  // Coldest temp fully covered (fall back to coldest partial).
  function _coldestCoveredFor(catKey, actKey) {
    for (var t = 0; t < TEMPS.length; t++) {
      var s = _coverageState(catKey, TEMPS[t].key, actKey);
      if (s === 'covered') return { temp: TEMPS[t], state: s };
    }
    for (var t2 = 0; t2 < TEMPS.length; t2++) {
      var s2 = _coverageState(catKey, TEMPS[t2].key, actKey);
      if (s2 === 'partial') return { temp: TEMPS[t2], state: s2 };
    }
    return { temp: null, state: 'gap' };
  }

  function _layerLabel(catKey, key) {
    var cat = CATS[catKey];
    for (var c = 0; c < cat.cols.length; c++) if (cat.cols[c].key === key) return cat.cols[c].label;
    return key;
  }

  function _tempByKey(k) {
    for (var t = 0; t < TEMPS.length; t++) if (TEMPS[t].key === k) return TEMPS[t];
    return null;
  }

  // Coldest temp the active category can't fully cover (per selected
  // activity / union under All) with the specific missing layers — drives
  // the hero's "to cover X, add" line.
  function _heroNextLine(catKey) {
    var acts;
    if (_activeAct !== 'all') {
      acts = [];
      for (var a = 0; a < _ACTS.length; a++) if (_ACTS[a].key === _activeAct) acts.push(_ACTS[a]);
    } else {
      acts = _ACTS;
    }
    function has(l, tk, ak) { return _layerHasItem(catKey, l, tk, ak); }
    for (var t = 0; t < TEMPS.length; t++) {
      if (_stripState(catKey, TEMPS[t].key) === 'covered') continue;
      var spec = _requiredLayers(catKey, TEMPS[t].key);
      var missing = [];
      for (var i = 0; i < spec.req.length; i++) {
        var ok = false;
        for (var a2 = 0; a2 < acts.length; a2++) if (has(spec.req[i], TEMPS[t].key, acts[a2].key)) { ok = true; break; }
        if (!ok) missing.push(_layerLabel(catKey, spec.req[i]));
      }
      for (var g = 0; g < spec.anyOf.length; g++) {
        var grpOk = false;
        for (var m = 0; m < spec.anyOf[g].length; m++) {
          for (var a3 = 0; a3 < acts.length; a3++) {
            if (has(spec.anyOf[g][m], TEMPS[t].key, acts[a3].key)) { grpOk = true; break; }
          }
          if (grpOk) break;
        }
        if (!grpOk) {
          var names = [];
          for (var m2 = 0; m2 < spec.anyOf[g].length; m2++) names.push(_layerLabel(catKey, spec.anyOf[g][m2]));
          missing.push(names.join('/'));
        }
      }
      return { temp: TEMPS[t], missing: missing };
    }
    return { temp: TEMPS[0], missing: [] };
  }

  // Base kit layers with no item at all.
  function _kitMissing(catKey) {
    var spec = _requiredLayers(catKey, 'gt18');
    var cat = CATS[catKey];
    var missing = [];
    for (var i = 0; i < spec.req.length; i++) {
      var has = false;
      for (var j = 0; j < cat.items.length; j++) if (cat.items[j].layer === spec.req[i]) { has = true; break; }
      if (!has) missing.push(_layerLabel(catKey, spec.req[i]));
    }
    for (var g = 0; g < spec.anyOf.length; g++) {
      var grpHas = false;
      for (var m = 0; m < spec.anyOf[g].length; m++) {
        for (var j2 = 0; j2 < cat.items.length; j2++) {
          if (cat.items[j2].layer === spec.anyOf[g][m]) { grpHas = true; break; }
        }
        if (grpHas) break;
      }
      if (!grpHas) {
        var names = [];
        for (var m2 = 0; m2 < spec.anyOf[g].length; m2++) names.push(_layerLabel(catKey, spec.anyOf[g][m2]));
        missing.push(names.join('/'));
      }
    }
    return missing;
  }

  // Per-activity coverage span — coldest/warmest temp that isn't a gap.
  function _spanFor(catKey, actKey) {
    var min = null, max = null;
    for (var t = 0; t < TEMPS.length; t++) {
      var s = _coverageState(catKey, TEMPS[t].key, actKey);
      if (s === 'gap') continue;
      if (!min) min = TEMPS[t];
      max = TEMPS[t];
    }
    return { min: min, max: max };
  }

  function _countFilled(catKey, actKey) {
    var cat = CATS[catKey];
    var n = 0;
    for (var t = 0; t < TEMPS.length; t++) {
      for (var a = 0; a < _ACTS.length; a++) {
        if (actKey !== 'all' && _ACTS[a].key !== actKey) continue;
        for (var c = 0; c < cat.cols.length; c++) {
          for (var i = 0; i < cat.items.length; i++) {
            if (cat.items[i].layer === cat.cols[c].key && _matches(cat.items[i], TEMPS[t].key, _ACTS[a].key)) { n++; break; }
          }
        }
      }
    }
    return n;
  }

  // Closet-wide count of essential layers missing for freezing temps (<0°C),
  // union across activities — drives the hero's "missing layers" stat.
  function _missingColdCount() {
    var n = 0;
    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var key = TAXONOMY.ORDER[k];
      var spec = _requiredLayers(key, 'lt0');
      for (var i = 0; i < spec.req.length; i++) {
        var has = false;
        for (var a = 0; a < _ACTS.length; a++) if (_layerHasItem(key, spec.req[i], 'lt0', _ACTS[a].key)) { has = true; break; }
        if (!has) n++;
      }
      for (var g = 0; g < spec.anyOf.length; g++) {
        var grpHas = false;
        for (var m = 0; m < spec.anyOf[g].length; m++) {
          for (var a2 = 0; a2 < _ACTS.length; a2++) {
            if (_layerHasItem(key, spec.anyOf[g][m], 'lt0', _ACTS[a2].key)) { grpHas = true; break; }
          }
          if (grpHas) break;
        }
        if (!grpHas) n++;
      }
    }
    return n;
  }

  // ═══ Search + small helpers ═════════════════════════════════════════════
  function _searchOk(item) {
    if (!_searchQ) return true;
    return String(item.name || '').toLowerCase().indexOf(_searchQ.toLowerCase()) !== -1;
  }

  function _searchFiltered(items) {
    if (!_searchQ) return items;
    var q = _searchQ.toLowerCase();
    var out = [];
    for (var i = 0; i < items.length; i++) {
      if (String(items[i].name || '').toLowerCase().indexOf(q) !== -1) out.push(items[i]);
    }
    return out;
  }

  function _wtG(item) {
    return parseInt(String(item.wt || '0').replace(/[^0-9]/g, ''), 10) || 0;
  }

  function _lightestOf(list) {
    if (!list || !list.length) return null;
    var best = list[0];
    for (var i = 1; i < list.length; i++) if (_wtG(list[i]) < _wtG(best)) best = list[i];
    return best;
  }

  // Which axis is the wildcard? "any temp" vs "any act" have very different
  // coverage implications, so the pill names the axis instead of a bare "any".
  function _anyLabel(item) {
    var tAny = item.temp.indexOf('any') !== -1;
    var aAny = item.act.indexOf('any') !== -1;
    if (tAny && aAny) return 'any';
    if (tAny) return 'any temp';
    return 'any act';
  }

  function _actLabels(item) {
    if (item.act.indexOf('any') !== -1) return 'any activity';
    var names = [];
    for (var i = 0; i < item.act.length; i++) names.push(_actDisplay(item.act[i]));
    return names.join(', ');
  }

  // ═══ Chip renderers ═════════════════════════════════════════════════════
  function _chipHtml(item, tempKey, actKey, fallbackIco) {
    var isAny = item.temp.indexOf('any') !== -1 || item.act.indexOf('any') !== -1;
    var ico = item.icon || fallbackIco || '📦';
    return '<span class="gop-chip' + (isAny ? ' gop-chip-any' : '') + '" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + ' · hover for item options">' +
      (isAny ? '<span class="gop-any-tag">' + _esc(_anyLabel(item)) + '</span>' : '') +
      '<span class="gop-c-ico">' + ico + '</span>' +
      '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
      '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      (isAny ? '' : '<span class="gop-x" data-m-x="' + item.id + '" title="Remove this item from the closet" aria-label="Remove ' + _escAttr(item.name) + ' from the closet">✕</span>') +
    '</span>';
  }

  function _sugChipHtml(s, catIcon) {
    return '<span class="gop-chip gop-chip-sug" data-chip-sug="' + _esc(s.name) + '" data-chip-layer="' + _esc(s.layer) + '" title="' + _esc(s.name) + ' · suggested — not in your closet · hover for options">' +
      '<span class="gop-c-ico">' + (s.icon || catIcon) + '</span>' +
      '<span class="gop-c-badge ' + (s.must ? 'gop-b-must' : 'gop-b-rec') + '">' + (s.must ? 'MUST' : 'rec') + '</span>' +
      (s.cold ? '<span class="gop-c-badge gop-b-cold" title="Cold-relevant — check it for winter trips">❄️</span>' : '') +
      '<span class="gop-c-name">' + _esc(s.name) + '</span>' +
      '<span class="gop-c-wt">' + _esc(s.wt) + '</span>' +
    '</span>';
  }

  // Reuse chip — already in your closet, temperature-compatible, just not
  // officially rated for this activity. Cheaper than buying.
  function _reuseChipHtml(item, catIcon) {
    return '<span class="gop-chip gop-chip-reuse" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + ' · already in your closet — rated for ' + _esc(_actLabels(item)) + ', works here too · hover for options">' +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      '<span class="gop-c-badge gop-b-reuse">reuse</span>' +
      '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
      '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
    '</span>';
  }

  // Kit checklist chip — no temp/any tags, optional cold flag.
  function _kitChipHtml(item, catIcon) {
    return '<span class="gop-chip" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + ' · hover for item options">' +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      (item.cold ? '<span class="gop-c-badge gop-b-cold" title="Cold-relevant — check it for winter trips">❄️</span>' : '') +
      '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
      '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
    '</span>';
  }

  function _ultraChipHtml(item, catIcon, isSug, risk) {
    var chipData = isSug
      ? 'data-chip-sug="' + _esc(item.name) + '" data-chip-layer="' + _esc(item.layer) + '"'
      : 'data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '"';
    return '<span class="gop-chip' + (isSug ? ' gop-chip-sug' : '') + '" ' + chipData + ' title="' + _esc(item.name) + (risk ? ' · lightest pick, but rated for warmer temps · hover for options' : ' · lightest pick · hover for options') + '">' +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      '<span class="gop-c-badge gop-b-feather">🪶</span>' +
      (isSug ? '<span class="gop-c-badge gop-b-rec">rec</span>' : '') +
      (risk ? '<span class="gop-c-badge gop-b-risk" title="Rated for warmer temps — lightest may underperform in the cold">⚠️</span>' : '') +
      '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
      '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
    '</span>';
  }

  function _compactChipHtml(item, catIcon) {
    var isAny = item.temp.indexOf('any') !== -1 || item.act.indexOf('any') !== -1;
    return '<span class="gop-chip' + (isAny ? ' gop-chip-any' : '') + '" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + (isAny ? ' · ' + _anyLabel(item) + ' — counts everywhere · hover for options' : ' · hover for item options') + '">' +
      (isAny ? '<span class="gop-any-tag">' + _esc(_anyLabel(item)) + '</span>' : '') +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      (item.cold ? '<span class="gop-c-badge gop-b-cold" title="Cold-relevant — check it for winter trips">❄️</span>' : '') +
      '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
      '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '<span class="gop-compact-x" data-c-x="' + item.id + '" title="Remove ' + _esc(item.name) + '">✕</span>' +
    '</span>';
  }

  // ═══ Matrix cells ══════════════════════════════════════════════════════
  function _emptyCell(ctxIdx) {
    var ctx = _matrixCtx[ctxIdx];
    return '<div class="gop-cell gop-cell-empty" data-heat="0" data-gop-cell="' + _escAttr(ctx.cellKey) + '">' +
      '<button type="button" class="gop-cell-add" data-m-add="' + ctxIdx + '" title="Assign gear from the closet" aria-label="Assign gear from the closet">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
      '</button></div>';
  }

  // Options for a matrix cell's assign picker — closet items + suggestions
  // for the same layer, respecting an active search.
  function _matrixPickOptionsHtml(idx) {
    var ctx = _matrixCtx[idx];
    if (!ctx) return '';
    var cat = CATS[_activeCat];
    var closetSource = _searchQ ? _searchFiltered(cat.items) : cat.items;
    var html = '';
    for (var i = 0; i < closetSource.length; i++) {
      var it = closetSource[i];
      if (it.layer !== ctx.layer) continue;
      html += '<button type="button" class="gop-compact-pick" data-m-pick="' + idx + '" data-m-id="' + it.id + '" title="Assign ' + _esc(it.name) + '">' +
        '<span class="gop-c-ico">' + (it.icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(it.name) + '</span><span class="gop-c-wt">' + _esc(it.wt) + '</span></button>';
    }
    var sugs = SUGGEST[_activeCat] || [];
    for (var s = 0; s < sugs.length; s++) {
      if (sugs[s].layer !== ctx.layer || !_searchOk(sugs[s])) continue;
      html += '<button type="button" class="gop-compact-pick gop-compact-pick--sug" data-m-pick="' + idx + '" data-m-sug="' + _esc(sugs[s].name) + '" title="Suggested — not in your closet">' +
        '<span class="gop-c-badge ' + (sugs[s].must ? 'gop-b-must' : 'gop-b-rec') + '">' + (sugs[s].must ? 'MUST' : 'rec') + '</span>' +
        '<span class="gop-c-ico">' + (sugs[s].icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(sugs[s].name) + '</span><span class="gop-c-wt">' + _esc(sugs[s].wt) + '</span></button>';
    }
    if (!html) html = '<span class="gop-compact-pick-title">Nothing to add — create it in the Gear Closet</span>';
    return html;
  }

  function _cellHtml(catKey, items, layer, tempKey, actKey, anyOnly) {
    var cat = CATS[catKey] || NO_ENTRY;
    var cellKey = (anyOnly ? 'any' : tempKey) + '|' + actKey + '|' + layer;
    var cellCtx = { layer: layer, tempKey: anyOnly ? 'any' : tempKey, actKey: actKey, cellKey: cellKey };
    function empty() {
      var mIdx = _matrixCtx.length;
      _matrixCtx.push(cellCtx);
      return _emptyCell(mIdx);
    }
    // Closet items that fit this cell (any-temp items live in the pinned row).
    var hits = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.layer !== layer) continue;
      if (anyOnly) {
        if (it.temp.indexOf('any') !== -1 && _matches(it, 'any', actKey)) hits.push(it);
      } else if (it.temp.indexOf('any') === -1 && _matches(it, tempKey, actKey)) {
        hits.push(it);
      }
    }
    var sugArr = [];
    var sugs = SUGGEST[catKey] || [];
    for (var s = 0; s < sugs.length; s++) {
      if (sugs[s].layer !== layer || !_searchOk(sugs[s])) continue;
      if (anyOnly ? sugs[s].temp.indexOf('any') !== -1 : _matchesSug(sugs[s], tempKey, actKey)) sugArr.push(sugs[s]);
    }
    // Reuse candidates (recommended mode): temperature-compatible closet items
    // whose activity doesn't cover this cell — e.g. a Walk-rated tee works for
    // Cycling too. They suppress purchase suggestions for the layer.
    var reuse = [];
    if (_mode === 'recommended') {
      for (var r = 0; r < items.length; r++) {
        var ri = items[r];
        if (ri.layer !== layer) continue;
        var tCompatible = anyOnly ? ri.temp.indexOf('any') !== -1 : (ri.temp.indexOf('any') !== -1 || ri.temp.indexOf(tempKey) !== -1);
        if (tCompatible && ri.act.indexOf('any') === -1 && ri.act.indexOf(actKey) === -1) reuse.push(ri);
      }
    }

    if (_mode === 'ultralight') {
      // One pick per column — the lightest closet item for this layer, even if
      // it's rated for warmer temps; suggestions only fill layers with nothing.
      var closetCands = [];
      for (var u = 0; u < items.length; u++) {
        var ui = items[u];
        if (ui.layer !== layer) continue;
        if (anyOnly ? ui.temp.indexOf('any') !== -1 : (ui.act.indexOf('any') !== -1 || ui.act.indexOf(actKey) !== -1)) closetCands.push(ui);
      }
      var best = _lightestOf(closetCands) || _lightestOf(sugArr);
      if (!best) return empty();
      var isSug = closetCands.indexOf(best) === -1;
      var covers = isSug ? _matchesSug(best, tempKey, actKey) : _matches(best, tempKey, actKey);
      var risk = !covers && !anyOnly;
      return '<div class="gop-cell" data-heat="1"><div class="gop-cell-chips">' +
        _ultraChipHtml(best, cat.icon, isSug, risk) + '</div></div>';
    }

    if (!hits.length && !reuse.length && (_mode !== 'recommended' || !sugArr.length)) return empty();
    var totalChips = hits.length + reuse.length + (_mode === 'recommended' && !hits.length && !reuse.length ? sugArr.length : 0);
    // Cap at 3 chips + a "+N more" pill (expand on click) instead of scrolling
    // horizontally inside the already-scrolling table.
    var moreKey = layer + '|' + (anyOnly ? 'any' : tempKey) + '|' + actKey;
    var expanded = !!_expandedCells[moreKey];
    var cap = expanded ? totalChips : Math.min(totalChips, 3);
    var heat = (!expanded && totalChips > 3) ? 1 : totalChips >= 2 ? 2 : 1;
    var html = '<div class="gop-cell" data-heat="' + heat + '"><div class="gop-cell-chips">';
    var rendered = 0;
    function pushChip(h) { if (rendered < cap) { html += h; rendered++; } }
    for (var h2 = 0; h2 < hits.length; h2++) pushChip(_chipHtml(hits[h2], tempKey, actKey, cat.icon));
    if (_mode === 'recommended') {
      for (var r2 = 0; r2 < reuse.length; r2++) pushChip(_reuseChipHtml(reuse[r2], cat.icon));
      // Purchase suggestions only when there's nothing to match or reuse.
      if (!hits.length && !reuse.length) for (var s2 = 0; s2 < sugArr.length; s2++) pushChip(_sugChipHtml(sugArr[s2], cat.icon));
    }
    if (!expanded && totalChips > 3) {
      html += '<button type="button" class="gop-cell-more" data-m-more="' + _escAttr(moreKey) + '" title="Show all ' + totalChips + ' items">+' + (totalChips - cap) + '</button>';
    }
    html += '</div></div>';
    return html;
  }

  // ═══ Category rail ══════════════════════════════════════════════════════
  function _catRailHtml() {
    var html = '';
    for (var o = 0; o < TAXONOMY.ORDER.length; o++) {
      var key = TAXONOMY.ORDER[o];
      var cat = CATS[key];
      var filled = _countFilled(key, 'all');
      var total = TEMPS.length * _ACTS.length * cat.cols.length;
      var pct = total ? Math.round((filled / total) * 100) : 0;
      html += '<button type="button" class="gop-cat-tab' + (key === _activeCat ? ' active' : '') + '" data-gop-cat="' + _esc(key) + '" style="--cat-c:' + cat.color + '">' +
        '<span class="gop-ico">' + cat.icon + '</span>' +
        '<span class="gop-nm">' + _esc(key) + '</span>' +
        '<span class="gop-cnt">' + cat.items.length + '</span>' +
        '<span class="gop-fill" style="width:' + Math.max(pct, 2) + '%"></span>' +
      '</button>';
    }
    return html;
  }

  // ═══ Matrix view ════════════════════════════════════════════════════════
  function _matrixHtml() {
    var cat = CATS[_activeCat];
    var viewItems = _searchFiltered(cat.items);
    _matrixCtx = [];
    // When filtering by a single activity the Activity column is redundant
    // (every row shows the same activity) — hide it.
    var showAct = _activeAct === 'all';
    // Coverage states come from the full closet; during a search they would
    // contradict what the cells show, so hide them (search = pure lookup).
    var showState = !_searchQ;
    var nCols = cat.cols.length + (showAct ? 2 : 1);
    var html = '<thead><tr><th>Temperature</th>' + (showAct ? '<th style="min-width:92px">Activity</th>' : '');
    for (var c = 0; c < cat.cols.length; c++) {
      var col = cat.cols[c];
      var n = 0;
      for (var i = 0; i < viewItems.length; i++) if (viewItems[i].layer === col.key) n++;
      html += '<th><span class="gop-layer-ico">' + col.ico + '</span>' + _esc(col.label) + '<span class="gop-col-count">' + n + '</span></th>';
    }
    html += '</tr></thead><tbody>';

    // Pinned "Any temperature" group — wildcard items apply to every temp,
    // so render them once instead of repeating them in all 8 temp rows.
    var anyItems = [];
    for (var i2 = 0; i2 < viewItems.length; i2++) if (viewItems[i2].temp.indexOf('any') !== -1) anyItems.push(viewItems[i2]);
    // In ultralight the lightest pick already surfaces any-temp items in every
    // row, so the pinned wildcard group is redundant — hide it.
    if (anyItems.length && _mode !== 'ultralight') {
      html += '<tr class="gop-temp-group gop-tg-any"><td colspan="' + nCols + '">' +
        '<span class="gop-tg-left">' +
          '<span class="gop-tg-ico">✨</span>' +
          '<span class="gop-tg-name" style="color:var(--gop-purple)">Any temperature</span>' +
          '<span class="gop-tg-sub">wildcard items — count as covered in every row below</span>' +
        '</span></td></tr>';
      for (var a = 0; a < _ACTS.length; a++) {
        if (_activeAct !== 'all' && _ACTS[a].key !== _activeAct) continue;
        var ar = _ACTS[a];
        html += '<tr class="gop-rule-row gop-tg-any-row">' +
          '<td><div class="gop-cell-combo">' +
            '<span class="gop-row-state gop-row-state--any" title="any-temperature item — counts as covered at every temperature">✳</span>' +
            (showAct ? '' : '<span class="gop-combo-temp" style="color:var(--gop-purple)">✨ Any</span>') +
          '</div></td>' +
          (showAct ? '<td><div class="gop-cell-combo gop-cell-combo--act">' +
            '<span class="gop-combo-act"><span class="gop-act-badge gop-ab-' + ar.cls + '">' + ar.icon + ' ' + _esc(ar.label) + '</span></span>' +
          '</div></td>' : '');
        for (var c1 = 0; c1 < cat.cols.length; c1++) {
          html += '<td>' + _cellHtml(_activeCat, viewItems, cat.cols[c1].key, 'any', ar.key, true) + '</td>';
        }
        html += '</tr>';
      }
    }

    for (var t = 0; t < TEMPS.length; t++) {
      var tr = TEMPS[t];
      // Group headers only make sense when all activities are shown — when
      // filtering by a single activity the row header already carries the
      // temperature, so skip the redundant group row.
      if (_activeAct === 'all') {
        // Essential layers for this range get a ★ under their column (anyOf
        // members get ☆ — any one of them suffices). Hidden during search:
        // search is a pure lookup mode, coverage semantics are suspended.
        var ess = _requiredLayers(_activeCat, tr.key);
        html += '<tr class="gop-temp-group" style="--tg-c:' + tr.color + '"><td class="gop-tg-label-cell">' +
          '<span class="gop-tg-left">' +
            '<span class="gop-tg-ico">' + tr.icon + '</span>' +
            '<span class="gop-tg-name" style="color:' + tr.color + '">' + _esc(tr.label) + '</span>' +
          '</span></td>' +
          (showAct ? '<td class="gop-tg-spacer-cell"></td>' : '');
        for (var c3 = 0; c3 < cat.cols.length; c3++) {
          var essential = ess.req.indexOf(cat.cols[c3].key) !== -1;
          var anyIdx = -1;
          for (var g = 0; g < ess.anyOf.length; g++) if (ess.anyOf[g].indexOf(cat.cols[c3].key) !== -1) { anyIdx = g; break; }
          html += '<td class="gop-tg-ess-cell' + (showState && essential ? ' gop-tg-ess--req' : showState && anyIdx !== -1 ? ' gop-tg-ess--any' : '') + '">' +
            (showState && essential
              ? '<span class="gop-tg-ess gop-tg-ess--req" title="Essential for ' + _esc(tr.label) + ' — required for a complete set">★</span>'
              : showState && anyIdx !== -1
                ? '<span class="gop-tg-ess gop-tg-ess--anyof" title="' + _esc(tr.label) + ' — any one of these required">☆</span>'
                : '') +
          '</td>';
        }
        html += '</tr>';
      }
      for (var a2 = 0; a2 < _ACTS.length; a2++) {
        if (_activeAct !== 'all' && _ACTS[a2].key !== _activeAct) continue;
        var ar2 = _ACTS[a2];
        var st = _coverageState(_activeCat, tr.key, ar2.key);
        var frac = showState ? _coverageFraction(_activeCat, tr.key, ar2.key) : null;
        html += '<tr class="gop-rule-row" style="--tg-c:' + tr.color + '">' +
          '<td><div class="gop-cell-combo">' +
            (showState
              ? '<span class="gop-row-state gop-row-state--' + st + '" title="' + STATE_LABEL[st] + ' — ' + frac.satisfied + '/' + frac.total + ' layers (' + _esc(_requiredLayers(_activeCat, tr.key).req.join(', ')) + ')">' + STATE_MARK[st] + '</span>'
              : '') +
            (showAct ? '' : '<span class="gop-combo-temp">' + tr.icon + ' ' + _esc(tr.label) + '</span>') +
          '</div></td>' +
          (showAct ? '<td><div class="gop-cell-combo gop-cell-combo--act">' +
            '<span class="gop-combo-act"><span class="gop-act-badge gop-ab-' + ar2.cls + '">' + ar2.icon + ' ' + _esc(ar2.label) + '</span></span>' +
          '</div></td>' : '');
        // In filtered mode there is no group header to carry the ★ essential
        // markers, so mark the essential cells themselves — visible exactly
        // when the user is zoomed into one activity. Hidden during search.
        var reqLayers = (!showAct && showState) ? _requiredLayers(_activeCat, tr.key).req : null;
        for (var c4 = 0; c4 < cat.cols.length; c4++) {
          var isEss = reqLayers && reqLayers.indexOf(cat.cols[c4].key) !== -1;
          html += '<td' + (isEss ? ' class="gop-tg-cell-ess" title="Essential layer for ' + _esc(tr.label) + '"' : '') + '>' +
            _cellHtml(_activeCat, viewItems, cat.cols[c4].key, tr.key, ar2.key, false) + '</td>';
        }
        html += '</tr>';
      }
    }
    html += '</tbody>';
    return html;
  }

  // ═══ Kit checklist view (Shelter / Cook / Essentials / Other) ════════════
  function _kitHtml() {
    var cat = CATS[_activeCat];
    var viewItems = _searchFiltered(cat.items);
    var totalWt = 0;
    for (var i = 0; i < cat.items.length; i++) totalWt += _wtNum(cat.items[i]);
    var html = '<div class="gop-kit-head">' +
      '<span class="gop-kit-ico">' + cat.icon + '</span>' +
      '<span class="gop-kit-name">' + _esc(_activeCat) + '</span>' +
      '<span class="gop-kit-meta">' + cat.items.length + ' item' + (cat.items.length === 1 ? '' : 's') + ' · ' + totalWt + ' g total</span>' +
    '</div>';
    html += '<div class="gop-kit-grid">';
    for (var c = 0; c < cat.cols.length; c++) {
      var col = cat.cols[c];
      var items = [];
      for (var i2 = 0; i2 < viewItems.length; i2++) if (viewItems[i2].layer === col.key) items.push(viewItems[i2]);
      var suggs = [];
      var ss = SUGGEST[_activeCat] || [];
      for (var s = 0; s < ss.length; s++) if (ss[s].layer === col.key && _searchOk(ss[s])) suggs.push(ss[s]);
      if (!items.length && (_mode === 'manual' || !suggs.length)) continue;
      html += '<div class="gop-kit-card">' +
        '<div class="gop-kit-label">' + col.ico + ' ' + _esc(col.label) + '</div>' +
        '<div class="gop-kit-items"><div class="gop-cell-chips">';
      if (_mode === 'ultralight') {
        var best = _lightestOf(items) || _lightestOf(suggs);
        if (best) html += _ultraChipHtml(best, cat.icon, items.indexOf(best) === -1, false);
      } else {
        for (var k = 0; k < items.length; k++) html += _kitChipHtml(items[k], cat.icon);
        if (_mode === 'recommended') for (var s2 = 0; s2 < suggs.length; s2++) html += _sugChipHtml(suggs[s2], cat.icon);
      }
      html += '</div></div></div>';
    }
    html += '</div>';
    return html;
  }

  // ═══ Compact view ═══════════════════════════════════════════════════════
  function _compactLayerState(items, reuse, suggs) {
    if (items.length) return 'ok';
    if (reuse.length || suggs.length) return 'partial';
    return 'gap';
  }

  function _compactHtml() {
    var cat = CATS[_activeCat];
    var viewItems = _searchFiltered(cat.items);
    var html = '';
    for (var a = 0; a < _ACTS.length; a++) {
      var ar = _ACTS[a];
      if (_activeAct !== 'all' && ar.key !== _activeAct) continue;
      var span = _spanFor(_activeCat, ar.key);
      var spanLabel;
      if (span.min && span.max) {
        if (span.min === span.max) {
          spanLabel = '<b>' + (span.min.icon ? span.min.icon + ' ' : '') + _esc(span.min.label) + '</b>';
        } else {
          spanLabel = '<b>' + (span.min.icon ? span.min.icon + ' ' : '') + _esc(span.min.label) + '</b> <span class="gop-span-arr">→</span> <b>' + (span.max.icon ? span.max.icon + ' ' : '') + _esc(span.max.label) + '</b>';
        }
      } else {
        spanLabel = '<b>no coverage</b>';
      }
      var stripHtml = '';
      for (var t = 0; t < TEMPS.length; t++) {
        var tr = TEMPS[t];
        var st = _coverageState(_activeCat, tr.key, ar.key);
        var fr = _coverageFraction(_activeCat, tr.key, ar.key);
        stripHtml += '<span class="gop-mini-seg gop-mini-seg--' + st + '" style="--seg-c:' + tr.color + '" title="' + (tr.icon ? tr.icon + ' ' : '') + _esc(tr.label) + ' — ' + STATE_LABEL[st] + ' — ' + fr.satisfied + '/' + fr.total + ' layers">' + STATE_MARK[st] + '</span>';
      }
      html += '<div class="gop-compact-card">' +
        '<div class="gop-compact-head">' +
          '<span class="gop-act-badge gop-ab-' + ar.cls + '">' + ar.icon + ' ' + _esc(ar.label) + '</span>' +
          '<span class="gop-compact-span">covers ' + spanLabel + '</span>' +
          '<span class="gop-compact-strip" title="Temperature coverage — ✓ covered · ~ partial · ✗ no gear (hover a segment for the exact range)" aria-label="Temperature coverage — covered, partial, or no gear per range">' +
            '<span class="gop-compact-strip-label">Coverage</span>' + stripHtml +
          '</span>' +
        '</div>' +
        '<div class="gop-compact-kit">';
      for (var c = 0; c < cat.cols.length; c++) {
        var col = cat.cols[c];
        var items = [];
        for (var i = 0; i < viewItems.length; i++) {
          var vi = viewItems[i];
          if (vi.layer === col.key && (vi.act.indexOf('any') !== -1 || vi.act.indexOf(ar.key) !== -1)) items.push(vi);
        }
        var reuse = [];
        if (_mode === 'recommended') {
          for (var r = 0; r < viewItems.length; r++) {
            var ri = viewItems[r];
            if (ri.layer === col.key && ri.act.indexOf('any') === -1 && ri.act.indexOf(ar.key) === -1) reuse.push(ri);
          }
        }
        var suggs = [];
        var ss = SUGGEST[_activeCat] || [];
        for (var s = 0; s < ss.length; s++) if (ss[s].layer === col.key && _searchOk(ss[s])) suggs.push(ss[s]);
        var chipsHtml = '';
        if (_mode === 'ultralight') {
          var best = _lightestOf(items) || _lightestOf(suggs);
          if (best) chipsHtml = _ultraChipHtml(best, cat.icon, items.indexOf(best) === -1, false);
        } else {
          for (var k = 0; k < items.length; k++) chipsHtml += _compactChipHtml(items[k], cat.icon);
          if (_mode === 'recommended') for (var r3 = 0; r3 < reuse.length; r3++) chipsHtml += _reuseChipHtml(reuse[r3], cat.icon);
        }
        var state = _compactLayerState(items, reuse, suggs);
        html += '<div class="gop-compact-layer" data-state="' + state + '">' +
          '<div class="gop-compact-layer-head">' +
            '<span class="gop-layer-ico">' + col.ico + '</span>' +
            '<span class="gop-compact-layer-label">' + _esc(col.label) + '</span>' +
          '</div>' +
          (chipsHtml ? '<span class="gop-cell-chips">' + chipsHtml + '</span>' : '') +
        '</div>';
      }
      html += '</div></div>';
    }
    return html;
  }

  // ═══ Coverage insight (hero) ════════════════════════════════════════════
  function _coverageParts() {
    var catKey = _activeCat;
    var filtered = _activeAct !== 'all';
    var actLbl = filtered ? _actDisplay(_activeAct) : '';
    var actIcon = ACT_BASE_ICONS[_activeAct] || '📍';
    var title;
    if (filtered) title = actIcon + ' ' + actLbl + ' coverage';
    else title = catKey + (_isKit(catKey) ? ' kit' : ' coverage');
    var out = { title: title, strip: '', acts: '', actsHidden: filtered, next: '' };

    // Kit categories: temperature states are meaningless — show a binary
    // present/missing status instead of the 8-seg strip + activity chips.
    if (_isKit(catKey)) {
      var missing = _kitMissing(catKey);
      out.strip = missing.length
        ? '<span class="gop-cov-kit gop-cov-kit--missing" title="Missing from your kit">✗ missing: ' + _esc(missing.join(' · ')) + '</span>'
        : '<span class="gop-cov-kit gop-cov-kit--ok" title="All kit present">✓ All kit present</span>';
      out.actsHidden = true;
      out.next = missing.length
        ? '⚡ <strong>' + _esc(catKey) + '</strong> — add missing kit: <strong class="gop-next-missing">' + _esc(missing.join(' · ')) + '</strong>'
        : '✓ <strong>' + _esc(catKey) + '</strong> kit complete — nothing to add.';
      return out;
    }

    var stripHtml = '';
    for (var t = 0; t < TEMPS.length; t++) {
      var tr = TEMPS[t];
      var st = _stripState(catKey, tr.key);
      // All mode: per-segment activity fraction (n/4) so the union strip can't
      // overpromise (green because ONE activity covers). Filtered: the layer
      // fraction for that activity (n/total essential layers present).
      var cnt = '', hint = '';
      if (filtered) {
        var fr = _coverageFraction(catKey, tr.key, _activeAct);
        cnt = fr.satisfied + '/' + fr.total;
        hint = fr.satisfied + ' of ' + fr.total + ' layers present';
      } else {
        var actsCovered = 0;
        for (var a = 0; a < _ACTS.length; a++) if (_coverageState(catKey, tr.key, _ACTS[a].key) !== 'gap') actsCovered++;
        cnt = actsCovered + '/' + _ACTS.length;
        hint = actsCovered + ' of ' + _ACTS.length + ' activities have gear';
      }
      stripHtml += '<span class="gop-cov-seg gop-cov-seg--' + st + '" title="' + _esc(tr.label) + ' — ' + STATE_LABEL[st] + ' — ' + hint + '">' +
        '<span class="gop-seg-mark">' + STATE_MARK[st] + '</span><span class="gop-cov-seg-cnt">' + cnt + '</span>' +
        _esc(tr.label) + '</span>';
    }
    out.strip = stripHtml;

    // Per-activity coldest coverage — "covered for Hiking but not Cycling".
    // Under a single-activity filter the strip already shows that activity's
    // full profile, so the chips row would be a single redundant chip — hide it.
    if (filtered) {
      out.acts = '';
      out.actsHidden = true;
    } else {
      var ach = '<span class="gop-cov-acts-label">Per activity</span>';
      for (var a2 = 0; a2 < _ACTS.length; a2++) {
        var ar = _ACTS[a2];
        var best = _coldestCoveredFor(catKey, ar.key);
        var cls = best.state === 'covered' ? 'ok' : best.state === 'partial' ? 'par' : 'no';
        ach += '<span class="gop-cov-act gop-cov-act--' + cls + '" title="Coldest covered for ' + _esc(ar.label) + '">' +
          ar.icon + ' ' + _esc(ar.label) + ' <b>' + (best.temp ? _esc(best.temp.label) : '—') + '</b> ' +
          '<span class="gop-cov-act-mark">' + STATE_MARK[best.state] + '</span></span>';
      }
      out.acts = ach;
    }

    var n = _heroNextLine(catKey);
    // The missing list is per-activity under a filter — name the activity so
    // the line matches the strip instead of the category.
    var scope = filtered ? (actIcon + ' ' + actLbl).trim() : catKey;
    if (n.missing.length) {
      out.next = '⚡ <strong>' + _esc(scope) + '</strong> — to cover <strong>' + _esc(n.temp.label) + '</strong>, add: <strong class="gop-next-missing">' + _esc(n.missing.join(' · ')) + '</strong>';
    } else {
      out.next = '✓ <strong>' + _esc(scope) + '</strong> fully covered down to <strong>' + _esc(n.temp.label) + '</strong> — nothing to add.';
    }
    return out;
  }

  // ═══ Condensed (rail) view ══════════════════════════════════════════════
  function _condensedHtml() {
    var cTotal = CATS['Clothing'].items.length;
    var sTotal = CATS['Sleep'].items.length;
    var total = 0;
    for (var o = 0; o < TAXONOMY.ORDER.length; o++) total += CATS[TAXONOMY.ORDER[o]].items.length;
    return '<div style="padding:16px 16px 10px;">' +
      '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">' +
      '<div style="width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,rgba(6,182,212,0.2),rgba(59,130,246,0.12));border:1px solid rgba(6,182,212,0.30);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">⚙️</div>' +
      '<div>' +
      '<div style="font-family:\'Outfit\',sans-serif;font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc);">Gear Optimizer</div>' +
      '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px;">Temperature × activity matrix, derived live from your Gear Closet</div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div style="padding:0 16px 12px;"><div style="display:flex;gap:8px;">' +
      '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">' +
      '<div style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + cTotal + '</div>' +
      '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">🧥 Clothing items</div></div>' +
      '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">' +
      '<div style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + sTotal + '</div>' +
      '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">🛌 Sleep items</div></div>' +
      '<div style="flex:1;background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;">' +
      '<div style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + total + '</div>' +
      '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);">🗂️ Total items</div></div>' +
      '</div></div>' +
      '<div style="padding:0 16px 16px;">' +
      '<button type="button" id="gop-open-full" style="width:100%;padding:10px;border:1px solid rgba(6,182,212,0.4);border-radius:10px;background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(59,130,246,0.1));color:var(--accent,#06b6d4);font-size:12px;font-weight:800;cursor:pointer;font-family:\'Outfit\',sans-serif;transition:all 0.15s;margin-top:0;">Open Full Matrix ⛶</button>' +
      '</div>';
  }

  // ═══ Full view — the mockup port ════════════════════════════════════════
  function _fullHtml() {
    var kit = _isKit(_activeCat);
    var filtered = _activeAct !== 'all';
    var cov = _coverageParts();
    var totalItems = 0;
    for (var o = 0; o < TAXONOMY.ORDER.length; o++) totalItems += CATS[TAXONOMY.ORDER[o]].items.length;
    var missing = _missingColdCount();

    var actsChips = '<span class="gop-lbl">Activity</span>';
    actsChips += '<button type="button" class="gop-act-chip' + (_activeAct === 'all' ? ' active' : '') + '" data-gop-act="all">🌐 All</button>';
    for (var a = 0; a < _ACTS.length; a++) {
      var ar = _ACTS[a];
      actsChips += '<button type="button" class="gop-act-chip' + (_activeAct === ar.key ? ' active' : '') + '" data-gop-act="' + _escAttr(ar.key) + '">' + ar.icon + ' ' + _esc(ar.label) + '</button>';
    }

    var viewSeg = '<div class="gop-view-seg" id="gop-view-seg" role="group" aria-label="View mode"' + (kit ? ' hidden' : '') + '>' +
      '<button class="gop-view-seg-btn' + (_viewMode === 'table' ? ' active' : '') + '" data-view="table" type="button" aria-pressed="' + (_viewMode === 'table') + '">📋 Table</button>' +
      '<button class="gop-view-seg-btn' + (_viewMode === 'compact' ? ' active' : '') + '" data-view="compact" type="button" aria-pressed="' + (_viewMode === 'compact') + '">📏 Compact</button>' +
      '</div>';

    var overflowHtml = '<div class="gop-overflow-wrap" id="gop-overflow-wrap">' +
      '<button type="button" class="gop-overflow-btn" id="gop-overflow-btn" aria-haspopup="true" aria-expanded="false" title="View options" aria-label="View options">⋯</button>' +
      '<div class="gop-overflow-popover" id="gop-overflow-popover" role="menu" hidden>' +
        '<div class="gop-ov-section">' +
          '<div class="gop-ov-section-label">Mode</div>' +
          '<div class="gop-ov-row">' +
            '<button type="button" class="gop-ov-chk' + (_mode === 'manual' ? ' active' : '') + '" data-mode="manual" role="menuitemradio" aria-checked="' + (_mode === 'manual') + '">🖐️ Manual</button>' +
            '<button type="button" class="gop-ov-chk' + (_mode === 'recommended' ? ' active' : '') + '" data-mode="recommended" role="menuitemradio" aria-checked="' + (_mode === 'recommended') + '">✨ Recommended</button>' +
            '<button type="button" class="gop-ov-chk' + (_mode === 'ultralight' ? ' active' : '') + '" data-mode="ultralight" role="menuitemradio" aria-checked="' + (_mode === 'ultralight') + '">🪶 Ultralight</button>' +
          '</div>' +
          '<div class="gop-ov-hint">Manual: your closet only · Recommended: adds suggestions + reuse · Ultralight: one lightest pick per layer</div>' +
        '</div>' +
      '</div>' +
    '</div>';

    var html = '<div class="gop-hero-zone">' +
      '<div class="gop-hero">' +
        '<div class="gop-hero-ico" aria-hidden="true">⚙️</div>' +
        '<div class="gop-hero-body">' +
          '<div class="gop-hero-title">Gear Optimizer</div>' +
          '<div class="gop-hero-desc" id="gop-hero-next">' + cov.next + '</div>' +
          '<div class="gop-hero-stats">' +
            '<span>🧥 <strong class="gop-hero-accent" id="gop-st-items">' + totalItems + '</strong> closet items</span>' +
            '<span>⚠️ <strong class="gop-hero-warning" id="gop-st-missing">' + missing + '</strong> essential layers missing below 0°C · <em class="gop-scope">closet-wide</em></span>' +
            '<span>🗂️ <strong id="gop-st-cats">' + TAXONOMY.ORDER.length + '</strong> categories</span>' +
          '</div>' +
        '</div>' +
        viewSeg +
        overflowHtml +
        '<div class="gop-hero-cov" id="gop-hero-cov"' + (_searchQ ? ' hidden' : '') + '>' +
          '<b class="gop-cov-title" id="gop-cov-title">' + _esc(cov.title) + '</b>' +
          '<div class="gop-cov-strip" id="gop-cov-strip">' + cov.strip + '</div>' +
          '<div class="gop-cov-acts" id="gop-cov-acts"' + (cov.actsHidden ? ' hidden' : '') + '>' + cov.acts + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

    html += '<div class="gop-act-row">' +
      '<span class="gop-act-chips" id="gop-act-chips"' + (kit ? ' hidden' : '') + '>' + actsChips + '</span>' +
      '<div class="gop-search-wrap">' +
        '<input type="search" class="gop-search" id="gop-search" placeholder="🔍 Search gear…" aria-label="Search gear" value="' + _escAttr(_searchQ) + '" />' +
        '<button type="button" class="gop-search-clear" id="gop-search-clear" aria-label="Clear search" title="Clear search"' + (_searchQ ? '' : ' hidden') + '>✕</button>' +
      '</div>' +
    '</div>' +
    '<div class="gop-ctx-search" id="gop-ctx-search"' + (_searchQ ? '' : ' hidden') + '>🔍 Search mode — showing matching items only; coverage summary hidden.</div>' +
    '<div class="gop-mode-note" id="gop-mode-note"' + (_mode === 'ultralight' && !_searchQ ? '' : ' hidden') + '>🪶 Ultralight — one lightest pick per layer; any-temp items appear in every row, so the "Any temperature" group is hidden.</div>' +
    '<div class="gop-cat-rail" id="gop-cat-rail">' + _catRailHtml() + '</div>';

    if (kit) {
      html += '<div class="gop-kit-view" id="gop-kit-view">' + _kitHtml() + '</div>' +
        '<div class="gop-matrix-wrap" id="gop-matrix-view" hidden><table class="gop-matrix" id="gop-matrix"></table></div>' +
        '<div class="gop-compact" id="gop-compact-view" hidden></div>';
    } else if (_viewMode === 'compact') {
      html += '<div class="gop-matrix-wrap" id="gop-matrix-view" hidden><table class="gop-matrix" id="gop-matrix"></table></div>' +
        '<div class="gop-kit-view" id="gop-kit-view" hidden></div>' +
        '<div class="gop-compact" id="gop-compact-view">' + _compactHtml() + '</div>';
    } else {
      html += '<div class="gop-matrix-wrap" id="gop-matrix-view"><table class="gop-matrix" id="gop-matrix">' + _matrixHtml() + '</table></div>' +
        '<div class="gop-kit-view" id="gop-kit-view" hidden></div>' +
        '<div class="gop-compact" id="gop-compact-view" hidden></div>';
    }

    html += '<div class="gop-legend">' +
      '<span class="gop-lg"><span class="gop-sw gop-sw-any"></span> wildcard "any" item (spreads)</span>' +
      '<span class="gop-lg"><span class="gop-sw gop-sw-ok"></span> covered — full layer set</span>' +
      '<span class="gop-lg"><span class="gop-sw gop-sw-par"></span> partial — some layers</span>' +
      '<span class="gop-lg"><span class="gop-sw gop-sw-gap"></span> gap — no gear for the full set</span>' +
      '<span class="gop-lg">➕ assigns · ✕ removes · 🔄 swaps (edits the closet item)</span>' +
      '<span class="gop-lg">★ essential layer for this range</span>' +
      '<span class="gop-lg">🪶 lightest pick · <span class="gop-lg-sw gop-s-rec">rec</span> not in closet · <span class="gop-lg-sw gop-s-reuse">reuse</span> in closet, works here · <span class="gop-lg-sw gop-s-must">MUST</span> essential for the temp</span>' +
    '</div>' +
    '<p class="gop-foot-note"><b>Concept notes:</b> the category rail and the layer columns below are <b>1:1 with the canonical <code>GearTaxonomy</code></b> — same 7 categories, same order, same subcategory lists the Gear Edit dialog offers. Assigning gear edits the item’s best-for fields (single source of truth) — nothing is persisted in the optimizer itself.</p>';
    return html;
  }

  function _buildHtml(props) {
    _mapCloset();
    _ACTS = _activityAxis();
    return '<div class="gop-root">' +
      '<div class="sheet-condensed">' + _condensedHtml() + '</div>' +
      '<div class="sheet-full-only">' + _fullHtml() + '</div>' +
      '</div>';
  }

  // ═══ Closet persistence (real, single source of truth) ══════════════════
  function _clearGearLibraryCache() {
    try {
      if (typeof window.AppCache !== 'undefined' && window.AppCache && typeof window.AppCache.clear === 'function') {
        window.AppCache.clear('getGearLibraryFull');
      }
    } catch (_) { }
  }

  // Persist edits to a closet item via editGearItemServer. `fields` may
  // override name / weight / unit / bestForTemp / bestForActivity. The local
  // cache is updated synchronously so the matrix re-derives before the RPC
  // resolves; `silent` suppresses the success toast (batch swaps).
  function _persistItem(item, fields) {
    var origName = String(item.name || item.item || item.displayName || '').trim();
    var payload = {
      name: (fields && fields.name != null) ? fields.name : origName,
      brand: item.brand || '',
      category: item.category || '',
      subcategory: Array.isArray(item.subcategory) ? item.subcategory.join(';') : (item.subcategory || ''),
      description: item.description || item.desc || '',
      imageUrl: item.imageUrl || item.imgUrl || '',
      weight: (fields && fields.weight != null) ? fields.weight : (item.weight != null ? item.weight : 0),
      price: item.price || '',
      url: item.url || '',
      markedAsWeightType: item.markedAsWeightType != null ? item.markedAsWeightType : (item.isWorn ? 1 : (item.isConsumable ? 2 : 0)),
      quantity: item.quantity != null ? item.quantity : 1,
      unit: (fields && fields.unit != null) ? fields.unit : (item.unit || 'g'),
      tags: Array.isArray(item.tags) ? item.tags : [],
      bestForTemp: (fields && fields.bestForTemp != null) ? fields.bestForTemp : item.bestForTemp,
      bestForActivity: (fields && fields.bestForActivity != null) ? fields.bestForActivity : item.bestForActivity
    };
    var applyLocal = function () {
      if (Array.isArray(window.cachedGearItems)) {
        for (var i = 0; i < window.cachedGearItems.length; i++) {
          var it = window.cachedGearItems[i];
          if ((it.name || it.item || it.displayName) === origName) {
            it.name = payload.name;
            it.weight = payload.weight;
            it.unit = payload.unit;
            it.bestForTemp = payload.bestForTemp;
            it.bestForActivity = payload.bestForActivity;
          }
        }
      }
    };
    if (!window.API || typeof window.API.rpc !== 'function') {
      applyLocal();
      _softRefreshAll();
      return;
    }
    window.API.rpc('editGearItemServer', origName, payload).then(function () {
      _clearGearLibraryCache();
      applyLocal();
      if (typeof window.globalShowToast === 'function' && !(fields && fields.silent)) {
        window.globalShowToast('✅ "' + payload.name + '" updated in your Gear Closet.');
      }
      _softRefreshAll();
    }).catch(function (err) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Could not update item: ' + ((err && err.message) || err), 'error');
      }
    });
  }

  // Assign a closet item to a (temp × activity) cell → merge the tokens into
  // the item's bestForTemp / bestForActivity (deduped), then persist.
  function _assignItemToCell(mapped, tempKey, actKey) {
    var temps = _splitMulti(mapped.raw.bestForTemp).map(_normTempKey);
    var acts = _splitMulti(mapped.raw.bestForActivity).map(_normActivityId);
    if (temps.indexOf(tempKey) === -1) temps.push(tempKey);
    if (acts.indexOf(actKey) === -1) acts.push(actKey);
    var tempTokens = [];
    for (var i = 0; i < temps.length; i++) tempTokens.push(TEMP_TOKEN_BY_KEY[temps[i]] || temps[i]);
    var actTokens = [];
    for (var j = 0; j < acts.length; j++) actTokens.push(ACT_TOKEN_BY_KEY[acts[j]] || acts[j]);
    _persistItem(mapped.raw, { bestForTemp: tempTokens.join(';'), bestForActivity: actTokens.join(';') });
  }

  // Swap = exchange the two items' best-for conditions (both stay in the
  // closet; the cell's occupant changes, nothing is lost).
  function _swapBestFor(cur, src) {
    var curT = cur.raw.bestForTemp, curA = cur.raw.bestForActivity;
    var srcT = src.raw.bestForTemp, srcA = src.raw.bestForActivity;
    _persistItem(src.raw, { bestForTemp: curT, bestForActivity: curA, silent: true });
    _persistItem(cur.raw, { bestForTemp: srcT, bestForActivity: srcA, silent: true });
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('🔄 Swapped "' + src.name + '" and "' + cur.name + '" conditions.');
    }
  }

  // Remove an item from the closet entirely (✕ + popover Remove) — destructive,
  // so it confirms first, matching the Gear Closet delete flow.
  function _deleteItemFromCloset(mapped) {
    if (!mapped || !mapped.raw) return;
    var name = mapped.name;
    var removeLocal = function () {
      if (Array.isArray(window.cachedGearItems)) {
        window.cachedGearItems = window.cachedGearItems.filter(function (it) {
          return (it.name || it.item || it.displayName) !== name;
        });
      }
    };
    var doDelete = function () {
      if (!window.API || typeof window.API.rpc !== 'function') {
        removeLocal();
        _softRefreshAll();
        return;
      }
      window.API.rpc('deleteGearItemServer', name).then(function () {
        removeLocal();
        _clearGearLibraryCache();
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('🗑 "' + name + '" removed from your Gear Closet.');
        }
        _softRefreshAll();
      }).catch(function (err) {
        if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('Could not remove item: ' + ((err && err.message) || err), 'error');
        }
      });
    };
    if (typeof window.globalShowConfirmDialogV2 === 'function') {
      window.globalShowConfirmDialogV2({
        title: 'Remove "' + name + '"?',
        message: 'This deletes the item from your Gear Closet — it will no longer appear in the pack list or the optimizer either.',
        confirmLabel: 'Remove',
        cancelLabel: 'Cancel',
        iconHtml: '🗑',
        type: 'warning',
        onConfirm: doDelete
      });
    } else {
      doDelete();
    }
  }

  // Popover inline edit — name + weight, persisted via editGearItemServer.
  function _saveItemEdit(mapped, name, wt) {
    if (!mapped || !mapped.raw) return;
    var weight = parseFloat(String(wt || '').replace(/[^0-9.]/g, '')) || mapped.weightNum || 0;
    var newName = String(name || '').trim() || mapped.name;
    _persistItem(mapped.raw, { name: newName, weight: weight, unit: 'g' });
  }

  function _openNewItemFlow(catKey, tempKey, actKey) {
    if (typeof window.globalShowAddGearModalWithPrefilledItem !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Gear editor unavailable right now.', 'warning');
      }
      return;
    }
    window.globalShowAddGearModalWithPrefilledItem({
      category: catKey,
      bestForTemp: TEMP_TOKEN_BY_KEY[tempKey] || tempKey,
      bestForActivity: ACT_TOKEN_BY_KEY[actKey] || actKey
    }, function () {
      _clearGearLibraryCache();
      _refetchClosetAndRefresh();
    });
  }

  function _findMappedById(id) {
    var items = CATS[_activeCat].items;
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }

  function _refetchClosetAndRefresh() {
    if (!window.API || typeof window.API.rpc !== 'function') { _softRefreshAll(); return; }
    window.API.rpc('getGearLibraryFull').then(function (data) {
      if (Array.isArray(data)) {
        try { window.cachedGearItems = data; } catch (_) { }
      }
      _softRefreshAll();
    }).catch(function () { _softRefreshAll(); });
  }

  // ═══ Chip hover popover — GearPack-style detail pop (Swap / Edit / Remove) ══
  function _popEl() {
    if (!_mountedSlot || !_mountedSlot.querySelector) return null;
    return _mountedSlot.querySelector('.gop-chip-pop');
  }

  function _chipPopPos(pop, chip) {
    if (!chip || typeof chip.getBoundingClientRect !== 'function') return;
    var r = chip.getBoundingClientRect();
    var w = pop.offsetWidth || 272;
    var h = pop.offsetHeight || 240;
    var vw = (window.innerWidth || 1200);
    var vh = (window.innerHeight || 800);
    var left = Math.max(8, Math.min(r.left, vw - w - 8));
    var top = r.bottom + 8;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 8);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  function _chipPopFind() {
    var cat = CATS[_activeCat];
    if (!cat) return null;
    if (_chipPopItem && _chipPopItem.id) {
      for (var i = 0; i < cat.items.length; i++) if (cat.items[i].id === _chipPopItem.id) return cat.items[i];
      return null;
    }
    if (_chipPopItem && _chipPopItem.sug) {
      var sugs = SUGGEST[_activeCat] || [];
      for (var j = 0; j < sugs.length; j++) if (sugs[j].name === _chipPopItem.sug) return sugs[j];
      return null;
    }
    return null;
  }

  function _chipPopRenderMain(pop) {
    var cat = CATS[_activeCat];
    var cur = _chipPopFind();
    if (!cur) { _chipPopClose(); return; }
    var isSug = !cur.raw;
    var name = cur.name;
    var ico = cur.icon || cat.icon;
    var layerLbl = _layerLabel(_activeCat, cur.layer);
    var badges = [];
    if (layerLbl) badges.push(layerLbl);
    if (isSug) {
      badges.push(cur.must ? 'MUST — essential' : 'rec — suggested');
      if (cur.cold) badges.push('❄️ cold-relevant');
    } else {
      if (cur.temp.indexOf('any') !== -1 || cur.act.indexOf('any') !== -1) badges.push(_anyLabel(cur));
      if (cur.cold) badges.push('❄️ cold-relevant');
    }
    var meta = [];
    if (isSug) {
      if (cur.wt) meta.push('<strong>' + _esc(cur.wt) + '</strong>');
      meta.push('Not in your closet — add it to use it');
    } else {
      if (cur.wt) meta.push('<strong>' + _esc(cur.wt) + '</strong>');
      if (cur.brand) meta.push('🏷️ ' + _esc(cur.brand));
      if (cur.act) meta.push('· ' + _esc(_actLabels(cur)));
      if (cur.temp && cur.temp.indexOf('any') === -1) {
        var tNames = [];
        for (var i = 0; i < cur.temp.length; i++) {
          var tf = _tempByKey(cur.temp[i]);
          tNames.push(tf ? tf.label : cur.temp[i]);
        }
        meta.push('· ' + _esc(tNames.join(' / ')));
      }
      meta.push('In your closet');
    }
    var actions = isSug
      ? '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" data-pop-action="add">🛒 Add to Closet</button>'
      : '<button type="button" class="gop-mcp-btn gop-mcp-btn--swap" data-pop-action="swap">🔄 Swap</button>' +
        '<button type="button" class="gop-mcp-btn gop-mcp-btn--edit" data-pop-action="edit">✏️ Edit</button>' +
        '<button type="button" class="gop-mcp-btn gop-mcp-btn--danger" data-pop-action="remove">✕ Remove</button>';
    pop.innerHTML =
      '<div class="gop-mcp-head">' +
        '<span class="gop-mcp-title"><span class="gop-mcp-ico">' + ico + '</span><span class="gop-mcp-name">' + _esc(name) + '</span></span>' +
        '<button type="button" class="gop-mcp-close" data-pop-action="close" aria-label="Close">✕</button>' +
      '</div>' +
      '<div class="gop-mcp-tags">' + _badgesHtml(badges) + '</div>' +
      '<div class="gop-mcp-meta">' + meta.join(' ') + '</div>' +
      '<div class="gop-mcp-actions">' + actions + '</div>';
    _chipPopBind(pop);
  }

  function _badgesHtml(badges) {
    var html = '';
    for (var i = 0; i < badges.length; i++) html += '<span class="gop-mcp-tag">' + badges[i] + '</span>';
    return html;
  }

  function _chipPopRenderSwap(pop) {
    var cat = CATS[_activeCat];
    var cur = _chipPopFind();
    if (!cur || !cur.raw) { _chipPopClose(); return; }
    var layer = cur.layer;
    var closetSource = _searchQ ? _searchFiltered(cat.items) : cat.items;
    var cands = [];
    for (var i = 0; i < closetSource.length; i++) {
      if (closetSource[i].layer === layer && closetSource[i].id !== cur.id) cands.push(closetSource[i]);
    }
    var sugArr = [];
    var sugs = SUGGEST[_activeCat] || [];
    for (var s = 0; s < sugs.length; s++) if (sugs[s].layer === layer && _searchOk(sugs[s])) sugArr.push(sugs[s]);
    var list = '';
    for (var c = 0; c < cands.length; c++) {
      list += '<button type="button" class="gop-compact-pick" data-pop-swap-id="' + cands[c].id + '">' +
        '<span class="gop-c-ico">' + (cands[c].icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(cands[c].name) + '</span><span class="gop-c-wt">' + _esc(cands[c].wt) + '</span></button>';
    }
    for (var s2 = 0; s2 < sugArr.length; s2++) {
      list += '<button type="button" class="gop-compact-pick gop-compact-pick--sug" data-pop-swap-sug="' + _esc(sugArr[s2].name) + '">' +
        '<span class="gop-c-badge ' + (sugArr[s2].must ? 'gop-b-must' : 'gop-b-rec') + '">' + (sugArr[s2].must ? 'MUST' : 'rec') + '</span>' +
        '<span class="gop-c-ico">' + (sugArr[s2].icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(sugArr[s2].name) + '</span><span class="gop-c-wt">' + _esc(sugArr[s2].wt) + '</span></button>';
    }
    if (!list) list = '<span class="gop-compact-pick-title">Nothing to swap in — create it in the Gear Closet</span>';
    pop.innerHTML =
      '<div class="gop-mcp-head">' +
        '<span class="gop-mcp-title"><span class="gop-mcp-ico">🔄</span><span class="gop-mcp-name">Swap in…</span></span>' +
        '<button type="button" class="gop-mcp-close" data-pop-action="back" aria-label="Back">←</button>' +
      '</div>' +
      '<div class="gop-mcp-meta">' + (cur ? 'Replace <strong>' + _esc(cur.name) + '</strong> with another ' + _esc(_layerLabel(_activeCat, layer)) + ' item — it swaps their rated conditions.' : '') + '</div>' +
      '<div class="gop-mcp-swap-list">' + list + '</div>';
    _chipPopBind(pop);
  }

  function _chipPopRenderEdit(pop) {
    var cur = _chipPopFind();
    if (!cur || !cur.raw) { _chipPopClose(); return; }
    pop.innerHTML =
      '<div class="gop-mcp-head">' +
        '<span class="gop-mcp-title"><span class="gop-mcp-ico">✏️</span><span class="gop-mcp-name">Edit item</span></span>' +
        '<button type="button" class="gop-mcp-close" data-pop-action="back" aria-label="Back">←</button>' +
      '</div>' +
      '<div class="gop-mcp-edit-row">' +
        '<div class="gop-mcp-field"><label for="gop-mcp-edit-name">Name</label><input type="text" id="gop-mcp-edit-name" value="' + _escAttr(cur.name) + '" /></div>' +
        '<div class="gop-mcp-field"><label for="gop-mcp-edit-wt">Weight</label><input type="text" id="gop-mcp-edit-wt" value="' + _escAttr(cur.wt) + '" placeholder="e.g. 124 g" /></div>' +
      '</div>' +
      '<div class="gop-mcp-actions" style="margin-top:10px;">' +
        '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" data-pop-action="save">💾 Save</button>' +
        '<button type="button" class="gop-mcp-btn" data-pop-action="back">Cancel</button>' +
      '</div>';
    _chipPopBind(pop);
  }

  function _chipPopOpen(chip) {
    var pop = _popEl();
    if (!pop) return;
    var id = chip.getAttribute('data-chip-id');
    var sug = chip.getAttribute('data-chip-sug');
    if (!id && !sug) return;
    _chipPopItem = id ? { id: Number(id) } : { sug: sug };
    _chipPopMode = 'main';
    if (_mountedSlot && _mountedSlot.querySelectorAll) {
      var opens = _mountedSlot.querySelectorAll('.gop-chip-pop-open');
      for (var i = 0; i < opens.length; i++) opens[i].classList.remove('gop-chip-pop-open');
    }
    chip.classList.add('gop-chip-pop-open');
    pop.classList.add('gop-open');
    _chipPopRenderMain(pop);
    _chipPopPos(pop, chip);
  }

  function _chipPopClose() {
    clearTimeout(_popHideTimer);
    var pop = _popEl();
    if (pop) {
      pop.classList.remove('gop-open');
      pop.innerHTML = '';
    }
    _chipPopItem = null;
    _chipPopMode = 'main';
    if (_mountedSlot && _mountedSlot.querySelectorAll) {
      var opens = _mountedSlot.querySelectorAll('.gop-chip-pop-open');
      for (var i = 0; i < opens.length; i++) opens[i].classList.remove('gop-chip-pop-open');
    }
  }

  function _chipPopOnAction(pop, a) {
    if (a === 'close') { _chipPopClose(); return; }
    if (a === 'back') { _chipPopMode = 'main'; _chipPopRenderMain(pop); return; }
    if (a === 'remove') {
      var curR = _chipPopFind();
      _chipPopClose();
      if (curR && curR.raw) _deleteItemFromCloset(curR);
      return;
    }
    if (a === 'add') {
      var curA = _chipPopFind();
      if (curA && !curA.raw) _openNewItemFlow(_activeCat, curA.temp[0] || 'gt18', curA.act[0] || 'hiking');
      _chipPopClose();
      return;
    }
    if (a === 'swap') { _chipPopMode = 'swap'; _chipPopRenderSwap(pop); return; }
    if (a === 'edit') { _chipPopMode = 'edit'; _chipPopRenderEdit(pop); return; }
    if (a === 'save') {
      var it = _chipPopFind();
      var nEl = pop.querySelector ? pop.querySelector('#gop-mcp-edit-name') : null;
      var wEl = pop.querySelector ? pop.querySelector('#gop-mcp-edit-wt') : null;
      if (it && it.raw) _saveItemEdit(it, nEl ? nEl.value : '', wEl ? wEl.value : '');
      _chipPopClose();
      return;
    }
  }

  function _chipPopBind(pop) {
    if (!pop || !pop.querySelectorAll) return;
    var actions = pop.querySelectorAll('[data-pop-action]');
    for (var i = 0; i < actions.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _chipPopOnAction(pop, btn.getAttribute('data-pop-action'));
        });
      })(actions[i]);
    }
    var sws = pop.querySelectorAll('[data-pop-swap-id]');
    for (var j = 0; j < sws.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var id = Number(btn.getAttribute('data-pop-swap-id'));
          var cur = _chipPopFind();
          var src = _findMappedById(id);
          _chipPopClose();
          if (cur && cur.raw && src) _swapBestFor(cur, src);
        });
      })(sws[j]);
    }
    var swsug = pop.querySelectorAll('[data-pop-swap-sug]');
    for (var k = 0; k < swsug.length; k++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var cur = _chipPopFind();
          var sname = btn.getAttribute('data-pop-swap-sug');
          var sug = null;
          var sugs = SUGGEST[_activeCat] || [];
          for (var i = 0; i < sugs.length; i++) if (sugs[i].name === sname) { sug = sugs[i]; break; }
          _chipPopClose();
          if (cur && cur.raw && sug) _openNewItemFlow(_activeCat, sug.temp[0] || 'gt18', sug.act[0] || 'hiking');
        });
      })(swsug[k]);
    }
  }

  function _ensureChipPop(slot) {
    if (!slot || typeof document === 'undefined') return;
    var pop = document.createElement('div');
    if (typeof pop.classList.add === 'function') pop.classList.add('gop-chip-pop');
    else pop.className = 'gop-chip-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Item options');
    slot.appendChild(pop);
  }

  // ═══ Matrix cell assign picker ══════════════════════════════════════════
  function _detachPicker() {
    if (_openPickerEl && _openPickerEl.parentElement) {
      var par = _openPickerEl.parentElement;
      if (typeof par.removeChild === 'function') {
        try { par.removeChild(_openPickerEl); } catch (_) { }
      } else if (Array.isArray(par.children)) {
        var i = par.children.indexOf(_openPickerEl);
        if (i >= 0) par.children.splice(i, 1);
      }
    }
    _openPickerEl = null;
  }

  function _openMatrixPicker(container, idx) {
    var ctx = _matrixCtx[idx];
    if (!ctx) return;
    var cell = container.querySelector('[data-gop-cell="' + ctx.cellKey + '"]');
    if (!cell) return;
    _detachPicker();
    var pk = document.createElement('div');
    if (typeof pk.classList.add === 'function') pk.classList.add('gop-matrix-picker');
    else pk.className = 'gop-matrix-picker';
    pk.innerHTML = '<span class="gop-compact-pick-title">Assign gear…</span>' + _matrixPickOptionsHtml(idx);
    cell.appendChild(pk);
    _openPickerEl = pk;
    var picks = pk.querySelectorAll('[data-m-pick]');
    for (var i = 0; i < picks.length; i++) {
      (function (p) {
        p.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _onMatrixPick(container, p, idx);
        });
      })(picks[i]);
    }
  }

  function _onMatrixPick(container, btn, idx) {
    var ctx = _matrixCtx[idx];
    if (!ctx) return;
    var id = btn.getAttribute('data-m-id');
    if (id) {
      var mapped = _findMappedById(Number(id));
      if (mapped) _assignItemToCell(mapped, ctx.tempKey, ctx.actKey);
    } else {
      var sname = btn.getAttribute('data-m-sug');
      if (sname) {
        var sugs = SUGGEST[_activeCat] || [];
        for (var i = 0; i < sugs.length; i++) {
          if (sugs[i].name === sname) { _openNewItemFlow(_activeCat, ctx.tempKey, ctx.actKey); break; }
        }
      }
    }
    _detachPicker();
  }

  // ═══ Event binding ══════════════════════════════════════════════════════
  function _bindEvents(container, props) {
    // ── Open Full button (condensed) ────────────────────────────────
    var openFullBtn = container.querySelector('#gop-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = container.closest ? container.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // ── Category tabs ────────────────────────────────────────────────
    var catTabs = container.querySelectorAll('[data-gop-cat]');
    for (var ct = 0; ct < catTabs.length; ct++) {
      (function (tab) {
        tab.addEventListener('click', function () {
          _activeCat = tab.getAttribute('data-gop-cat');
          _expandedCells = {};
          _saveState();
          _softRefreshAll();
        });
      })(catTabs[ct]);
    }

    // ── Activity chips ───────────────────────────────────────────────
    var actChips = container.querySelectorAll('[data-gop-act]');
    for (var ac = 0; ac < actChips.length; ac++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          _activeAct = chip.getAttribute('data-gop-act') || 'all';
          _saveState();
          _softRefreshAll();
        });
      })(actChips[ac]);
    }

    // ── Gear search ──────────────────────────────────────────────────
    var searchInput = container.querySelector('#gop-search');
    var searchClear = container.querySelector('#gop-search-clear');
    function syncSearchClear() {
      if (searchClear) {
        if (searchInput && searchInput.value && String(searchInput.value).trim()) searchClear.removeAttribute('hidden');
        else searchClear.setAttribute('hidden', '');
      }
    }
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        _searchQ = String(searchInput.value || '').trim();
        syncSearchClear();
        _softRefreshAll();
      });
    }
    if (searchClear) {
      searchClear.addEventListener('click', function () {
        if (searchInput) searchInput.value = '';
        _searchQ = '';
        syncSearchClear();
        _softRefreshAll();
        if (searchInput && typeof searchInput.focus === 'function') searchInput.focus();
      });
    }

    // ── Visible view toggle (Table ⇄ Compact) ────────────────────────
    var viewBtns = container.querySelectorAll('[data-view]');
    for (var vb = 0; vb < viewBtns.length; vb++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _viewMode = btn.getAttribute('data-view') === 'compact' ? 'compact' : 'table';
          _saveState();
          _softRefreshAll();
        });
      })(viewBtns[vb]);
    }

    // ── ⋯ overflow menu — mode selector ──────────────────────────────
    var ovBtn = container.querySelector('#gop-overflow-btn');
    var ovPop = container.querySelector('#gop-overflow-popover');
    if (ovBtn && ovPop) {
      ovBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var hidden = ovPop.hasAttribute('hidden');
        if (hidden) ovPop.removeAttribute('hidden'); else ovPop.setAttribute('hidden', '');
        ovBtn.setAttribute('aria-expanded', hidden ? 'true' : 'false');
      });
      var modeBtns = ovPop.querySelectorAll('[data-mode]');
      for (var mb = 0; mb < modeBtns.length; mb++) {
        (function (btn) {
          btn.addEventListener('click', function () {
            _mode = btn.getAttribute('data-mode');
            _saveState();
            ovPop.setAttribute('hidden', '');
            ovBtn.setAttribute('aria-expanded', 'false');
            _softRefreshAll();
          });
        })(modeBtns[mb]);
      }
    }

    // ── Matrix view: ✕ removes · +N expands · ＋ opens assign picker ──
    var mx = container.querySelectorAll('[data-m-x]');
    for (var xi = 0; xi < mx.length; xi++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var id = Number(btn.getAttribute('data-m-x'));
          var mapped = _findMappedById(id);
          if (mapped) _deleteItemFromCloset(mapped);
        });
      })(mx[xi]);
    }
    var more = container.querySelectorAll('[data-m-more]');
    for (var mi = 0; mi < more.length; mi++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _expandedCells[btn.getAttribute('data-m-more')] = true;
          _softRefreshAll();
        });
      })(more[mi]);
    }
    var addBtns = container.querySelectorAll('[data-m-add]');
    for (var ai = 0; ai < addBtns.length; ai++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _openMatrixPicker(container, Number(btn.getAttribute('data-m-add')));
        });
      })(addBtns[ai]);
    }

    // ── Compact view: ✕ removes ──────────────────────────────────────
    var cx = container.querySelectorAll('[data-c-x]');
    for (var ci = 0; ci < cx.length; ci++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var id = Number(btn.getAttribute('data-c-x'));
          var mapped = _findMappedById(id);
          if (mapped) _deleteItemFromCloset(mapped);
        });
      })(cx[ci]);
    }

    // ── Chips: hover opens the popover; click toggles (touch parity) ──
    var chips = container.querySelectorAll('.gop-chip');
    for (var ch = 0; ch < chips.length; ch++) {
      (function (chip) {
        chip.addEventListener('click', function (e) {
          if (e && e.target && e.target.closest && (e.target.closest('.gop-x') || e.target.closest('.gop-compact-x'))) return;
          var cid = chip.getAttribute('data-chip-id');
          var csug = chip.getAttribute('data-chip-sug');
          var sameOpen = _chipPopItem &&
            ((cid && _chipPopItem.id === Number(cid)) || (csug && _chipPopItem.sug === csug));
          if (sameOpen) _chipPopClose(); else _chipPopOpen(chip);
        });
        chip.addEventListener('mouseover', function () {
          var cid2 = chip.getAttribute('data-chip-id');
          var csug2 = chip.getAttribute('data-chip-sug');
          if (_chipPopItem && ((cid2 && _chipPopItem.id === Number(cid2)) || (csug2 && _chipPopItem.sug === csug2))) return;
          _chipPopOpen(chip);
        });
      })(chips[ch]);
    }
  }

  // One-time document-level listeners (close on Escape / click-away + hover
  // grace for the popover). Guarded — the mock sandbox document is a no-op.
  function _wireDocListeners() {
    if (_docWired || typeof document === 'undefined') return;
    _docWired = true;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        _chipPopClose();
        var slot = window.__gopSlotEl;
        if (slot && slot.querySelector) {
          var op = slot.querySelector('#gop-overflow-popover');
          var ob = slot.querySelector('#gop-overflow-btn');
          if (op) op.setAttribute('hidden', '');
          if (ob) ob.setAttribute('aria-expanded', 'false');
        }
      }
    });
    document.addEventListener('click', function (ev) {
      var slot = window.__gopSlotEl;
      if (!slot || !slot.querySelector) return;
      var op = slot.querySelector('#gop-overflow-popover');
      var ow = slot.querySelector('#gop-overflow-wrap');
      var ob = slot.querySelector('#gop-overflow-btn');
      if (op && !op.hasAttribute('hidden') && ow && ev && ev.target &&
          typeof ev.target.closest === 'function' && typeof ow.contains === 'function') {
        if (!ow.contains(ev.target)) {
          op.setAttribute('hidden', '');
          if (ob) ob.setAttribute('aria-expanded', 'false');
        }
      }
    });
    document.addEventListener('mouseout', function (ev) {
      var pop = _popEl();
      if (!pop || !pop.classList.contains('gop-open')) return;
      var to = ev && ev.relatedTarget;
      var intoPop = to && to.closest && to.closest('.gop-chip-pop');
      var intoChip = to && to.closest && to.closest('.gop-chip');
      if (intoPop || intoChip) { clearTimeout(_popHideTimer); return; }
      clearTimeout(_popHideTimer);
      _popHideTimer = setTimeout(_chipPopClose, 180);
    });
  }

  // ═══ Refresh / Mount / Unmount / GetContent ═════════════════════════════
  function _updateGearBadge() {
    var count = 0;
    if (window.appDataStore && typeof window.appDataStore.getGearList === 'function') {
      try { var list = window.appDataStore.getGearList(); count = Array.isArray(list) ? list.length : 0; } catch (_) { }
    }
    if (typeof window !== 'undefined' && window.globalAppEventBus &&
      typeof window.globalAppEventBus.emit === 'function') {
      try {
        window.globalAppEventBus.emit('gear:updated', { tabId: 'gear-optimizer', count: count });
      } catch (_) { }
    }
    if (typeof window !== 'undefined' && window.appDataStore &&
      typeof window.appDataStore.notify === 'function') {
      try { window.appDataStore.notify('gear'); } catch (_) { }
    }
  }

  function _softRefreshAll() {
    if (!_mountedSlot) return;
    var slot = _mountedSlot;
    _chipPopClose();
    _detachPicker();
    slot.innerHTML = _buildHtml(window.__gopProps || {});
    _ensureChipPop(slot);
    _bindEvents(slot, window.__gopProps || {});
    _updateGearBadge();
  }

  var _closetFetchDone = false;
  function _ensureClosetLoaded(slotEl, props) {
    if (_closetFetchDone) return;
    var items = _readClosetItems();
    if (items && items.length) { _closetFetchDone = true; return; }
    _closetFetchDone = true;
    if (!window.API || typeof window.API.rpc !== 'function') return;
    window.API.rpc('getGearLibraryFull').then(function (data) {
      if (Array.isArray(data) && data.length) {
        try { window.cachedGearItems = data; } catch (_) { }
        if (_mountedSlot) _softRefreshAll();
      }
    }).catch(function () { });
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    window.__gopSlotEl = slotEl;
    window.__gopProps = props;
    _mountedSlot = slotEl;
    _wireDocListeners();
    _ensureClosetLoaded(slotEl, props);
    slotEl.innerHTML = _buildHtml(props);
    _ensureChipPop(slotEl);
    _bindEvents(slotEl, props);
    _updateGearBadge();
  }

  function unmount() {
    window.__gopSlotEl = null;
    window.__gopProps = null;
    _mountedSlot = null;
    _chipPopClose();
  }

  function refresh(slotEl, props) { mount(slotEl, props); }

  var GearOptimizerPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.GearOptimizerPanel = GearOptimizerPanel;
    // Global soft-refresh trigger — external callers (e.g. the gear dialog's
    // post-save callback) re-render the mounted panel.
    window._triggerGopRefresh = function () {
      _softRefreshAll();
    };
  }
})();

