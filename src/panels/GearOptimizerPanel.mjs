(function () {
  'use strict';

  // GearKit — canonical gear recommendation vocabulary (src/services/GearKit.mjs,
  // bridged as window.GearKit by the shell module block before this include
  // runs; the test harness injects it the same way). Every piece of shared
  // vocabulary below (bands, matcher, SUGGEST, weights, escapes) delegates to
  // it — no parallel copies. `GK` is read once at module definition time; if
  // the service is absent the surface degrades instead of throwing (the same
  // contract as the window.GearTaxonomy bridge).
  var GK = (typeof window !== 'undefined' && window.GearKit) ? window.GearKit : null;

  // ── Shared gear-item detail popover styles ────────────────────────────
  // The cell-hover dialog is the SAME dialog the Gear Pack shows on row hover
  // (src/components/GearItemDetail.mjs — user request: "make this shareable").
  // Inject the shared css once (id 'gid-styles'); the pack reuses it when
  // present instead of duplicating. Injected at module init like the pack's
  // own style element; absent (test sandbox without the include) → the
  // popover falls back to its compact markup.
  (function _injectGidStyles() {
    try {
      if (typeof document === 'undefined') return;
      if (document.getElementById('gid-styles')) return;
      if (typeof window === 'undefined' || !window.GearItemDetail || typeof window.GearItemDetail.css !== 'function') return;
      var st = document.createElement('style');
      st.id = 'gid-styles';
      st.textContent = window.GearItemDetail.css();
      (document.head || document.documentElement).appendChild(st);
    } catch (_) { /* best-effort */ }
  })();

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
  var _viewMode = 'compact';       // 'table' | 'compact' (compact is the default landing view)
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
  var _popHideTimer = null;

  // ── v3 Simulator & Guides State ──
  var _simEnabled = false;
  var _simTemp = 5;
  var _simWeather = 'clear';       // 'clear' | 'rain' | 'wind' | 'snow'
  var _simTripStyle = 'overnight'; // 'overnight' | 'day' | 'multi'
  var _showRequiredBadges = false;
  var _modeNoteDismissed = false;   // ✕ on the mode note — dismissed forever
  var _showGaps = true;             // ⋯ overflow toggle — hides all gap indicators when off
  var _anatomyTemp = 'range5_8';
  var _anatomyAct = 'hiking';
  var _activeFilters = { wildcards: false, heavy: false };

  // ── Full Matrix row sort (table view) ──
  // Temperature bands: 'asc' = coldest first (canonical default), 'desc' =
  // warmest first. Activities within each band: 'order' = canonical default,
  // 'asc' = A–Z, 'desc' = Z–A. Only the Full Matrix (table) view consumes
  // these; compact/kit views keep their own canonical order.
  var _sortTempDir = 'asc';   // 'asc' | 'desc'
  var _sortActDir = 'order';  // 'order' | 'asc' | 'desc'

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
      var sim = ls.getItem(STORAGE_PREFIX + 'sim');
      if (sim === '1' || sim === 'true') _simEnabled = true;
      var st = ls.getItem(STORAGE_PREFIX + 'temp');
      if (st && !isNaN(Number(st))) _simTemp = Number(st);
      var sw = ls.getItem(STORAGE_PREFIX + 'weather');
      if (sw) _simWeather = sw;
      var ss = ls.getItem(STORAGE_PREFIX + 'style');
      if (ss) _simTripStyle = ss;
      var rb = ls.getItem(STORAGE_PREFIX + 'req');
      if (rb === '1' || rb === 'true') _showRequiredBadges = true;
      var flt = ls.getItem(STORAGE_PREFIX + 'filters');
      if (flt) {
        var parsed = JSON.parse(flt);
        if (parsed && typeof parsed === 'object') {
          // `gaps` was retired from the filters (moved to ⋯ as Show Gaps).
          _activeFilters = {
            wildcards: !!parsed.wildcards,
            heavy: !!parsed.heavy
          };
        }
      }
      var gp = ls.getItem(STORAGE_PREFIX + 'gaps');
      if (gp === '0' || gp === 'false') _showGaps = false;
      var nd = ls.getItem(STORAGE_PREFIX + 'noted');
      if (nd === '1' || nd === 'true') _modeNoteDismissed = true;
      var st = ls.getItem(STORAGE_PREFIX + 'sorttemp');
      if (st === 'asc' || st === 'desc') _sortTempDir = st;
      var sa = ls.getItem(STORAGE_PREFIX + 'sortact');
      if (sa === 'order' || sa === 'asc' || sa === 'desc') _sortActDir = sa;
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
      ls.setItem(STORAGE_PREFIX + 'sim', _simEnabled ? '1' : '0');
      ls.setItem(STORAGE_PREFIX + 'temp', String(_simTemp));
      ls.setItem(STORAGE_PREFIX + 'weather', _simWeather);
      ls.setItem(STORAGE_PREFIX + 'style', _simTripStyle);
      ls.setItem(STORAGE_PREFIX + 'req', _showRequiredBadges ? '1' : '0');
      ls.setItem(STORAGE_PREFIX + 'gaps', _showGaps ? '1' : '0');
      ls.setItem(STORAGE_PREFIX + 'noted', _modeNoteDismissed ? '1' : '0');
      ls.setItem(STORAGE_PREFIX + 'filters', JSON.stringify(_activeFilters));
      ls.setItem(STORAGE_PREFIX + 'sorttemp', _sortTempDir);
      ls.setItem(STORAGE_PREFIX + 'sortact', _sortActDir);
    } catch (_) { }
  }

  // ═══ Escaping ════════════════════════════════════════════════════════════
  function _esc(s) {
    // Shared escape (GearKit) — trivial pass-through degrade when absent.
    return GK ? GK.esc(s) : String(s == null ? '' : s);
  }
  function _escAttr(s) {
    return GK ? GK.escAttr(s) : String(s == null ? '' : s);
  }

  // ═══ Canonical taxonomy + layer columns ══════════════════════════════════
  // Mirrors src/services/GearTaxonomy.mjs exactly (same order, same
  // categories, same subcategory lists) — the canonical taxonomy IS the
  // single source of truth for the category/subcategory order, including
  // Clothing's body-part progression (head → torso → legs → bottom/feet).
  // Column keys are the display abbreviation; each maps to exactly one
  // taxonomy subcategory.
  var TAXONOMY = {
    ORDER: ['Clothing', 'Companion', 'Sleep', 'Shelter', 'Cook & Hydration', 'Essentials', 'Other'],
    CATEGORIES: {
      'Clothing': { label: 'Clothing', icon: '🧥', color: '#38bdf8',
        subs: ['Accessories', 'Gloves', 'Active Layer', 'Camp Layer', 'Shell', 'Bottoms', 'Socks', 'Shoes'] },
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
  // Expert gap-fill catalog — shared with the Gear Pack (GearKit).
  var SUGGEST = GK ? GK.SUGGEST : {};

  // ═══ Temperature + activity axes ════════════════════════════════════════
  // Canonical grading (matches the app): lt0 → red, 0–5 → purple, 5–15 →
  // cyan, 15+ → gold. Same tone spans multiple ranges on purpose.
  // Shared with the Gear Pack via GearKit — same bands, same colors.
  var TEMPS = GK ? GK.TEMPS : [];
  var TEMP_IDX = {};
  (function () { for (var i = 0; i < TEMPS.length; i++) TEMP_IDX[TEMPS[i].key] = i; })();

  var ACT_BASE_ICONS = GK ? GK.ACT_BASE_ICONS : {};
  var ACT_BASE_CLS = GK ? GK.ACT_BASE_CLS : {};
  var ACT_ID_LABELS = GK ? GK.ACT_ID_LABELS : {};
  var TEMP_TOKEN_BY_KEY = GK ? GK.TEMP_TOKEN_BY_KEY : {};
  var ACT_TOKEN_BY_KEY = GK ? GK.ACT_TOKEN_BY_KEY : {};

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
    return GK ? GK.splitMulti(v) : (v == null ? ['any'] : String(v).trim() ? String(v).trim().split(/[;|]/).map(function (x) { return x.trim(); }).filter(Boolean) : ['any']);
  }

  function _normTempKey(key) {
    return GK ? GK.normTempKey(key) : 'any';
  }

  // The Activities Customisation plugin gates the activity axis: when it is
  // disabled the whole matrix collapses to 'any activity' — no activity
  // filters, no per-activity columns, everything matches any activity token.
  function _activitiesPluginEnabled() {
    try {
      return window.localStorage.getItem('plugin_activities') !== 'false';
    } catch (_) { return true; }
  }

  // Activity-independent categories (user request): Companion (dog gear)
  // and Sleep (sleep system) are the same for every activity — a dog bowl or
  // a sleeping pad doesn't care whether the trip is hiking or cycling. Their
  // matrix collapses to the single 'any' pseudo-activity (like the
  // plugin-off path): no activity chips, no per-activity rows, one row per
  // temperature.
  function _categoryHasActivities(catKey) {
    return catKey !== 'Companion' && catKey !== 'Sleep';
  }

  function _normActivityId(label) {
    return GK ? GK.normActivityId(label) : String(label == null ? '' : label).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  }

  function _actDisplay(id) {
    return GK ? GK.actDisplay(id) : String(id == null ? '' : id);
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
    // Plugin disabled OR activity-independent category (Companion / Sleep)
    // → single 'any' pseudo-activity; items match on temp only.
    if (!_activitiesPluginEnabled() || !_categoryHasActivities(_activeCat)) {
      return [{ key: 'any', label: 'Any Activity', icon: '✨', cls: 'any' }];
    }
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
    // Shared canonical layer classifier (GearKit) — same recognition both
    // surfaces use (subcategory token → layer column).
    return GK ? GK.layerFor(item, catKey) : '';
  }

  function _wtLabel(raw) {
    return GK ? GK.wtLabel(raw) : '';
  }

  function _wtNum(item) {
    return GK ? GK.wtNum(item) : Number(item && item.weightNum) || 0;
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
  function _isKit(catKey) { return GK ? GK.isKit(catKey) : false; }

  // Coverage model — shared with the Gear Pack (GearKit). Weather overrides
  // are applied locally below in _requiredLayers.
  var LAYER_SETS = GK ? GK.LAYER_SETS : {};

  var STATE_MARK = { covered: '✓', partial: '~', gap: '✗' };
  var STATE_LABEL = { covered: 'covered', partial: 'partial', gap: 'no gear' };

  // Inline background declaration for a chip's temperature micro-bar — the
  // colors come ONLY from GearKit's canonical TEMPS palette (tempGradient),
  // never a parallel hex set in CSS. Compact degrade: same canonical colors.
  function _tempBarStyle(tempArr) {
    if (GK && typeof GK.tempGradient === 'function') return GK.tempGradient(tempArr);
    if (!tempArr || tempArr.indexOf('any') !== -1 || tempArr.length > 3) {
      return 'background:linear-gradient(90deg,#fca5a5,#c4b5fd,#67e8f9,#fcd34d);';
    }
    var cold = tempArr.indexOf('lt0') !== -1 || tempArr.indexOf('range0_2') !== -1 || tempArr.indexOf('range2_5') !== -1;
    if (cold) return 'background:linear-gradient(90deg,#fca5a5,#c4b5fd);';
    var mild = tempArr.indexOf('range5_8') !== -1 || tempArr.indexOf('range8_12') !== -1;
    if (mild) return 'background:#67e8f9;';
    return 'background:#fcd34d;';
  }

  function _requiredLayers(catKey, tempKey) {
    // Weather-adjusted requirement spec — the SAME canonical function the
    // Gear Pack's missing-mandatory detection calls (GearKit
    // requiredLayersForBand with the same normalized weather token), so
    // both surfaces flag the SAME required layers. Previously each surface
    // hand-rolled its own override with subtly different triggers.
    if (GK && typeof GK.requiredLayersForBand === 'function') {
      return GK.requiredLayersForBand(catKey, tempKey, _simWeather);
    }
    // No GearKit (early boot / exotic test) — legacy inline fallback.
    var base = GK ? GK.requiredLayers(catKey, tempKey) : { req: [], anyOf: [] };
    var req = base.req.slice();
    var idx = TEMP_IDX[tempKey] != null ? TEMP_IDX[tempKey] : 7;
    if (catKey === 'Clothing') {
      if (_simWeather === 'rain' || _simWeather === 'snow') {
        if (req.indexOf('shell') === -1) req.push('shell');
        if (idx <= 2) {
          if (req.indexOf('gloves') === -1) req.push('gloves');
          if (req.indexOf('acc') === -1) req.push('acc');
        }
      } else if (_simWeather === 'wind') {
        if (idx <= 5 && req.indexOf('shell') === -1) req.push('shell');
      }
    }
    return { req: req, anyOf: base.anyOf || [] };
  }

  function _matches(item, tempKey, actKey) {
    // Shared best-for matcher (GearKit) — same engine the Gear Pack uses.
    return GK ? GK.matchForBandActivity(item, tempKey, actKey)
      : (item.temp.indexOf('any') !== -1 || item.temp.indexOf(tempKey) !== -1)
        && (actKey === 'any' || item.act.indexOf('any') !== -1 || item.act.indexOf(actKey) !== -1);
  }

  function _matchesSug(s, tempKey, actKey) {
    return GK ? GK.matchForBandActivity(s, tempKey, actKey) : _matches(s, tempKey, actKey);
  }

  // Does the cell for (tempKey × actKey) show gear for this layer? Closet
  // items always count; in Recommended / Ultralight the mode ALSO fills
  // empty required layers with SUGGEST chips (the same catalog the cells
  // render), so those count toward coverage too — otherwise the row badge
  // would keep screaming "gap" while the cell shows a suggestion chip
  // (user: "I see the rows all the same" — badges contradicted the cells).
  // Manual mode stays closet-only (it recommends nothing, optimizer parity).
  function _layerHasItem(catKey, layerKey, tempKey, actKey) {
    var cat = CATS[catKey];
    for (var i = 0; i < cat.items.length; i++) {
      if (cat.items[i].layer === layerKey && _matches(cat.items[i], tempKey, actKey)) return true;
    }
    if (_mode !== 'recommended' && _mode !== 'ultralight') return false;
    var sugs = (GK && typeof GK.suggestFor === 'function')
      ? GK.suggestFor(catKey, tempKey, actKey)
      : (SUGGEST[catKey] || []);
    for (var s = 0; s < sugs.length; s++) {
      if (sugs[s].layer === layerKey && _matchesSug(sugs[s], tempKey, actKey)) return true;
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

  function _layerLabel(catKey, key) {
    var cat = CATS[catKey];
    for (var c = 0; c < cat.cols.length; c++) if (cat.cols[c].key === key) return cat.cols[c].label;
    return key;
  }

  function _tempByKey(k) {
    return GK ? GK.tempByKey(k) : null;
  }

  // Activity badge chips for the item-details popover (user: the meta line
  // showed "any activity &middot; 15–18°C" — the escaped entity rendered
  // literally). Reuses the canonical gop-act-badge palette (hike green / run
  // red / cycling cyan / walk blue / any purple) so the popover matches the
  // matrix activity badges. Returns '' when the item has no activity.
  function _actBadgeChips(actArr) {
    if (!Array.isArray(actArr) || !actArr.length) return '';
    var out = [];
    for (var i = 0; i < actArr.length; i++) {
      var key = _normActivityId(actArr[i]);
      if (!key) continue;
      if (key === 'any') {
        out.push('<span class="gop-act-badge gop-ab-any">\u2728 Any</span>');
        continue;
      }
      var label = _actDisplay(key);
      var ico = ACT_BASE_ICONS[key] || '\uD83D\uDCCD';
      var cls = ACT_BASE_CLS[key] || 'oth';
      out.push('<span class="gop-act-badge gop-ab-' + cls + '">' + ico + ' ' + _esc(label) + '</span>');
    }
    return out.join('');
  }

  // Temperature range chip for the item-details popover (user request:
  // "item details, show the temperature range for that item") — canonical
  // GearKit gradient strip + band labels, identical to the pack's chip.
  function _tempChipHtml(tempArr) {
    var keys = Array.isArray(tempArr) && tempArr.length ? tempArr.slice() : ['any'];
    var grad = _tempBarStyle(keys);
    if (!grad) grad = 'background:linear-gradient(90deg,#fca5a5,#c4b5fd,#67e8f9,#fcd34d);';
    var lbl = 'Any temp';
    if (keys.indexOf('any') === -1) {
      var labels = [];
      for (var i = 0; i < keys.length; i++) {
        var band = _tempByKey(keys[i]);
        labels.push(band && band.label ? band.label : keys[i]);
      }
      lbl = labels.join(' \u00B7 ');
    }
    return '<span class="dh-temp-bar" style="' + grad + '" aria-hidden="true"></span>' +
      '<span class="dh-temp-lbl">\uD83C\uDF21\uFE0F ' + _esc(lbl) + '</span>';
  }

  // Temperature band containing a live temperature — drives the simulator's
  // Auto-Optimize, Pack Summary and compact anatomy preview (they must follow
  // the slider, not the last anatomy band the user happened to open).
  function _bandForTemp(temp) {
    // Shared band mapping (GearKit) — the pack's trip forecast lands on the
    // exact same row the matrix renders.
    return GK ? GK.bandForTemp(temp) : 'range5_8';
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

  // ═══ Search + small helpers ═════════════════════════════════════════════
  function _searchOk(item) {
    if (!_searchQ) return true;
    return String(item.name || '').toLowerCase().indexOf(_searchQ.toLowerCase()) !== -1;
  }

  function _searchFiltered(items) {
    if (!_searchQ && !_activeFilters.wildcards && !_activeFilters.heavy) return items;
    var q = _searchQ.toLowerCase();
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (_activeFilters.wildcards && it.temp.indexOf('any') !== -1) continue;
      if (_activeFilters.heavy && _wtG(it) > 200) continue;
      if (q && String(it.name || '').toLowerCase().indexOf(q) === -1) continue;
      out.push(it);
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
    return GK ? GK.anyLabel(item) : 'any';
  }

  function _actLabels(item) {
    return GK ? GK.actLabels(item.act) : '';
  }

  // ═══ Chip renderers ═════════════════════════════════════════════════════
  function _chipHtml(item, tempKey, actKey, fallbackIco) {
    var isAny = item.temp.indexOf('any') !== -1 || item.act.indexOf('any') !== -1;
    var ico = item.icon || fallbackIco || '📦';
    var barCls = _tempBarStyle(item.temp);
    return '<span class="gop-chip' + (isAny ? ' gop-chip-any' : '') + '" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + ' · hover for item options">' +
      '<span class="chip-temp-bar" style="' + barCls + '"></span>' +
      (isAny ? '<span class="gop-any-tag">' + _esc(_anyLabel(item)) + '</span>' : '') +
      '<span class="gop-c-ico">' + ico + '</span>' +
      // gop-c-main: icon left, vertically centred; name on top, weight as
      // the sublabel below (user request — chip text no longer runs flat).
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
      (isAny ? '' : '<span class="gop-x" data-m-x="' + item.id + '" title="Remove this item from the closet" aria-label="Remove ' + _escAttr(item.name) + ' from the closet">✕</span>') +
    '</span>';
  }

  function _sugChipHtml(s, catIcon) {
    var barCls = _tempBarStyle(s.temp);
    return '<span class="gop-chip gop-chip-sug" data-chip-sug="' + _esc(s.name) + '" data-chip-layer="' + _esc(s.layer) + '" title="' + _esc(s.name) + ' · recommended — not in your closet · hover for options">' +
      '<span class="chip-temp-bar" style="' + barCls + '"></span>' +
      // Badges first, then the icon — same order as the ANY-group chips
      // (user request: badges before icon everywhere). Suggestions are by
      // definition NOT in the closet, so the purple NOT-IN-CLOSET badge
      // rides ALONGSIDE the MUST/rec badge (user: "if not in closet we need
      // to show it, even if we have a MUST or recommended badge").
      // Icon-only badges (user: text badges take too much space): MUST ⚠ /
      // rec ✦ / NOT-IN-CLOSET 🚫 as single glyphs with their badge color;
      // the title (and the hover item-detail overlay) carries the full text.
      '<span class="gop-c-badge gop-b-ico ' + (s.must ? 'gop-b-must' : 'gop-b-rec') + '" title="' + (s.must ? 'REQUIRED — essential' : 'RECOMMENDED — suggested') + '">' + (s.must ? '&#9888;' : '&#10022;') + '</span>' +
      '<span class="gop-c-badge gop-b-ico gop-b-missing" title="NOT IN CLOSET">&#128683;</span>' +
      '<span class="gop-c-ico">' + (s.icon || catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(s.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(s.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  // Reuse chip — already in your closet, temperature-compatible, just not
  // officially rated for this activity. Cheaper than buying.
  function _reuseChipHtml(item, catIcon) {
    var barCls = _tempBarStyle(item.temp);
    return '<span class="gop-chip gop-chip-reuse" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + ' · already in your closet — rated for ' + _esc(_actLabels(item)) + ', works here too · hover for options">' +
      '<span class="chip-temp-bar" style="' + barCls + '"></span>' +
      '<span class="gop-c-badge gop-b-reuse">reuse</span>' +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  // Kit checklist chip — no temp/any tags, optional cold flag.
  function _kitChipHtml(item, catIcon) {
    var barCls = _tempBarStyle(item.temp);
    return '<span class="gop-chip" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + ' · hover for item options">' +
      '<span class="chip-temp-bar" style="' + barCls + '"></span>' +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  function _ultraChipHtml(item, catIcon, isSug, risk) {
    var chipData = isSug
      ? 'data-chip-sug="' + _esc(item.name) + '" data-chip-layer="' + _esc(item.layer) + '"'
      : 'data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '"';
    var barCls = _tempBarStyle(item.temp);
    return '<span class="gop-chip' + (isSug ? ' gop-chip-sug' : '') + '" ' + chipData + ' title="' + _esc(item.name) + (risk ? ' · lightest pick, but rated for warmer temps · hover for options' : ' · lightest pick · hover for options') + '">' +
      '<span class="chip-temp-bar" style="' + barCls + '"></span>' +
      '<span class="gop-c-badge gop-b-ico gop-b-feather">🪶</span>' +
      (isSug ? '<span class="gop-c-badge gop-b-ico gop-b-rec" title="RECOMMENDED — suggested">&#10022;</span>' : '') +
      // Ultralight suggestion chips are NOT in the closet — keep the purple
      // NOT-IN-CLOSET badge alongside the rec/feather (same rule as the
      // matrix suggestion chips).
      (isSug ? '<span class="gop-c-badge gop-b-ico gop-b-missing" title="NOT IN CLOSET">&#128683;</span>' : '') +
      (risk ? '<span class="gop-c-badge gop-b-ico gop-b-risk" title="Rated for warmer temps — lightest may underperform in the cold">&#9888;&#65039;</span>' : '') +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
    '</span>';
  }

  function _compactChipHtml(item, catIcon) {
    var isAny = item.temp.indexOf('any') !== -1 || item.act.indexOf('any') !== -1;
    var barCls = _tempBarStyle(item.temp);
    return '<span class="gop-chip' + (isAny ? ' gop-chip-any' : '') + '" data-chip-id="' + item.id + '" data-chip-layer="' + _esc(item.layer) + '" title="' + _esc(item.name) + (isAny ? ' · ' + _anyLabel(item) + ' — counts everywhere · hover for options' : ' · hover for item options') + '">' +
      '<span class="chip-temp-bar" style="' + barCls + '"></span>' +
      (isAny ? '<span class="gop-any-tag">' + _esc(_anyLabel(item)) + '</span>' : '') +
      '<span class="gop-c-ico">' + (item.icon || catIcon) + '</span>' +
      '<span class="gop-c-main">' +
        '<span class="gop-c-name">' + _esc(item.name) + '</span>' +
        '<span class="gop-c-wt">' + _esc(item.wt) + '</span>' +
      '</span>' +
      '<span class="gop-compact-x" data-c-x="' + item.id + '" title="Remove ' + _esc(item.name) + '">✕</span>' +
    '</span>';
  }

  // ═══ Matrix cells ══════════════════════════════════════════════════════
  function _emptyCell(ctxIdx) {
    var ctx = _matrixCtx[ctxIdx];
    return '<div class="gop-cell gop-cell-empty" data-heat="0" data-gop-cell="' + _escAttr(ctx.cellKey) + '">' +
      '<button type="button" class="gop-cell-add" data-m-add="' + ctxIdx + '" title="Create a new gear item for this layer" aria-label="Create a new gear item for this layer">' +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
      '</button></div>';
  }

  function _cellHtml(catKey, items, layer, tempKey, actKey, anyOnly) {
    var cat = CATS[catKey] || NO_ENTRY;
    var cellKey = (anyOnly ? 'any' : tempKey) + '|' + actKey + '|' + layer;
    var cellCtx = { layer: layer, tempKey: anyOnly ? 'any' : tempKey, actKey: actKey, cellKey: cellKey };
    var isReq = _requiredLayers(catKey, tempKey).req.indexOf(layer) !== -1;
    function empty() {
      var mIdx = _matrixCtx.length;
      _matrixCtx.push(cellCtx);
      // A cell is a "missing required slot" when the layer is essential at
      // this temperature but nothing is assigned. The gold cell highlight is
      // driven by the Show Gaps toggle (gap info visible); the ⚠️ REQ badge
      // stays behind the separate Required Slot Badges toggle.
      var missingReq = _showGaps && isReq && !anyOnly;
      // The ⚠️ missing-slot badge is gated by the Required Slot Badges
      // toggle ALONE — the gold cell wash stays behind Show Gaps, but the
      // indicator must not disappear just because Show Gaps is off (user:
      // "Required Slot Badges ON … but I don't see it — no longer working";
      // the two toggles were wrongly coupled).
      var reqBadge = (_showRequiredBadges && isReq && !anyOnly)
        ? '<span class="cell-req-indicator req-missing" title="Required layer — missing">\u26A0\uFE0F</span>'
        : '';
      return '<div class="gop-cell gop-cell-empty' + (missingReq ? ' cell-req-missing-slot' : '') + '"' + (missingReq ? ' title="Required layer — no gear assigned"' : '') + ' data-heat="0" data-gop-cell="' + _escAttr(cellKey) + '">' +
        reqBadge +
        '<button type="button" class="gop-cell-add" data-m-add="' + mIdx + '" title="Create a new gear item for this layer" aria-label="Create a new gear item for this layer">' +
        '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
        '</button></div>';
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
    // Canonical SUGGEST lookup (GearKit suggestFor) — the SAME band ×
    // activity filter the Gear Pack's gap-fill uses, so both surfaces
    // recommend the SAME suggestions. The any-temp row fetches the
    // any-temp subset (all activities — matches the pre-shared behavior).
    var sugs = (GK && typeof GK.suggestFor === 'function')
      ? GK.suggestFor(catKey, anyOnly ? 'any' : tempKey, anyOnly ? 'any' : actKey)
      : SUGGEST[catKey] || [];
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
      var reqBadgeUl = (_showRequiredBadges && isReq && !anyOnly)
        ? '<span class="cell-req-indicator req-filled" title="Required layer (Equipped)">\u2713</span>'
        : '';
      return '<div class="gop-cell" data-heat="1"><div class="gop-cell-chips">' +
        reqBadgeUl + _ultraChipHtml(best, cat.icon, isSug, risk) + '</div></div>';
    }

    if (!hits.length && !reuse.length && (_mode !== 'recommended' || !sugArr.length)) return empty();
    var totalChips = hits.length + reuse.length + (_mode === 'recommended' && !hits.length && !reuse.length ? sugArr.length : 0);
    // Cap at 3 chips + a "+N more" pill (expand on click) instead of scrolling
    // horizontally inside the already-scrolling table.
    var moreKey = layer + '|' + (anyOnly ? 'any' : tempKey) + '|' + actKey;
    var expanded = !!_expandedCells[moreKey];
    var cap = expanded ? totalChips : Math.min(totalChips, 3);
    var heat = (!expanded && totalChips > 3) ? 1 : totalChips >= 2 ? 2 : 1;
    var reqBadgeNorm = (_showRequiredBadges && isReq && !anyOnly)
      ? '<span class="cell-req-indicator req-filled" title="Required layer (Equipped)">\u2713</span>'
      : '';
    var html = '<div class="gop-cell" data-heat="' + heat + '"><div class="gop-cell-chips">' + reqBadgeNorm;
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
    // Row sort (Full Matrix): temperature bands run coldest→warmest by
    // default ('asc'); Warmest first reverses them. Activities inside each
    // band keep the canonical axis order unless the user picks A–Z / Z–A
    // (label sort). Only row EMISSION is affected — coverage math stays on
    // the full _ACTS axis (it is order-independent).
    var temps = TEMPS.slice();
    if (_sortTempDir === 'desc') temps.reverse();
    var acts = _ACTS;
    if (_sortActDir !== 'order') {
      acts = _ACTS.slice();
      var actDir = _sortActDir === 'desc' ? -1 : 1;
      acts.sort(function (a, b) { return actDir * String(a.label).localeCompare(String(b.label)); });
    }
    // When filtering by a single activity the Activity column is redundant
    // (every row shows the same activity) — hide it. Activity-independent
    // categories (Companion / Sleep) collapse to one 'any' row per
    // temperature, so the column is redundant there too.
    var showAct = _activeAct === 'all' && _categoryHasActivities(_activeCat);
    // Coverage states come from the full closet; during a search they would
    // contradict what the cells show, so hide them (search = pure lookup).
    var showState = !_searchQ;
    var nCols = cat.cols.length + (showAct ? 2 : 1);
    // Row-sort controls live on the headers: Temperature toggles
    // coldest-first ⇄ warmest-first (▲/▼), Activity cycles canonical order
    // → A–Z → Z–A. Only row EMISSION is affected — coverage math stays on
    // the canonical axes (order-independent).
    var tempArrow = _sortTempDir === 'asc' ? '▲' : '▼';
    var tempSortTxt = _sortTempDir === 'asc' ? 'Coldest first — click to sort warmest first' : 'Warmest first — click to sort coldest first';
    var actArrow = _sortActDir === 'order' ? '⇅' : (_sortActDir === 'asc' ? '▲' : '▼');
    var actSortTxt = _sortActDir === 'order' ? 'Canonical order — click for A–Z' : (_sortActDir === 'asc' ? 'A–Z — click for Z–A' : 'Z–A — click to restore canonical order');
    var html = '<thead><tr>' +
      '<th aria-sort="' + (_sortTempDir === 'asc' ? 'ascending' : 'descending') + '"><button type="button" class="gop-th-sort" data-sort-temp="1" title="Sort rows by temperature — ' + tempSortTxt + '">Temperature <span class="gop-th-sort-arrow" aria-hidden="true">' + tempArrow + '</span></button></th>' +
      (showAct ? '<th aria-sort="' + (_sortActDir === 'order' ? 'none' : (_sortActDir === 'asc' ? 'ascending' : 'descending')) + '" style="min-width:92px"><button type="button" class="gop-th-sort" data-sort-act="1" title="Sort activities — ' + actSortTxt + '">Activity <span class="gop-th-sort-arrow" aria-hidden="true">' + actArrow + '</span></button></th>' : '');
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
        '</span></td></tr>';
      for (var a = 0; a < acts.length; a++) {
        if (_activeAct !== 'all' && acts[a].key !== _activeAct) continue;
        var ar = acts[a];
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

    for (var t = 0; t < temps.length; t++) {
      var tr = temps[t];
      // Group headers only make sense when all activities are shown — when
      // filtering by a single activity the row header already carries the
      // temperature, so skip the redundant group row.
      if (_activeAct === 'all') {
        html += '<tr class="gop-temp-group" style="--tg-c:' + tr.color + '"><td class="gop-tg-label-cell">' +
          '<span class="gop-tg-left">' +
            '<span class="gop-tg-ico">' + tr.icon + '</span>' +
            '<span class="gop-tg-name" style="color:' + tr.color + '">' + _esc(tr.label) + '</span>' +
          '</span></td>' +
          (showAct ? '<td class="gop-tg-spacer-cell"></td>' : '');
        // One empty cell per layer column keeps the header row aligned with
        // the data rows below (the essential-layer ★ markers were removed).
        for (var c3 = 0; c3 < cat.cols.length; c3++) {
          html += '<td class="gop-tg-ess-cell"></td>';
        }
        html += '</tr>';
      }
      for (var a2 = 0; a2 < acts.length; a2++) {
        if (_activeAct !== 'all' && acts[a2].key !== _activeAct) continue;
        var ar2 = acts[a2];
        var st = _coverageState(_activeCat, tr.key, ar2.key);
        var frac = showState ? _coverageFraction(_activeCat, tr.key, ar2.key) : null;
        // Show Gaps off → drop the partial/gap state badges (gap info hidden);
        // the ✓ covered badge stays as positive feedback.
        var showBadge = showState && (_showGaps || st === 'covered');
        html += '<tr class="gop-rule-row" style="--tg-c:' + tr.color + '">' +
          '<td><div class="gop-row-meta">' +
            '<div class="gop-cell-combo">' +
              (showBadge
                ? '<span class="gop-row-state gop-row-state--' + st + '" title="' + STATE_LABEL[st] + ' — ' + frac.satisfied + '/' + frac.total + ' layers (' + _esc(_requiredLayers(_activeCat, tr.key).req.join(', ')) + ')">' + STATE_MARK[st] + '</span>'
                : '') +
              (showAct ? '' : '<span class="gop-combo-temp">' + tr.icon + ' ' + _esc(tr.label) + '</span>') +
            '</div>' +
            '<button type="button" class="btn-row-preview" data-open-anatomy-temp="' + tr.key + '" data-open-anatomy-act="' + ar2.key + '" title="Preview Layering Anatomy for ' + _esc(tr.label) + ' ' + _esc(ar2.label) + '" aria-label="Preview Layering Anatomy for ' + _esc(tr.label) + ' ' + _esc(ar2.label) + '"><span aria-hidden="true">🥼</span></button>' +
          '</div></td>' +
          (showAct ? '<td><div class="gop-cell-combo gop-cell-combo--act">' +
            '<span class="gop-combo-act"><span class="gop-act-badge gop-ab-' + ar2.cls + '">' + ar2.icon + ' ' + _esc(ar2.label) + '</span></span>' +
          '</div></td>' : '');
        for (var c4 = 0; c4 < cat.cols.length; c4++) {
          html += '<td>' + _cellHtml(_activeCat, viewItems, cat.cols[c4].key, tr.key, ar2.key, false) + '</td>';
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
  function _compactHtml() {
    var cat = CATS[_activeCat];
    var viewItems = _searchFiltered(cat.items);
    _matrixCtx = []; // compact "+" buttons index into the same assign picker
    var html = '';
    var simBand = _bandForTemp(_simTemp);
    for (var a = 0; a < _ACTS.length; a++) {
      var ar = _ACTS[a];
      if (_activeAct !== 'all' && ar.key !== _activeAct) continue;
      var span = _spanFor(_activeCat, ar.key);
      var spanLabel;
      if (span.min && span.max) {
        if (span.min === span.max) {
          spanLabel = '<span class="span-t-point span-cold">' + _esc(span.min.label) + '</span>';
        } else {
          spanLabel = '<span class="span-t-point span-cold">' + _esc(span.min.label) + '</span> <span class="span-arrow">→</span> <span class="span-t-point span-warm">' + _esc(span.max.label) + '</span>';
        }
      } else {
        spanLabel = '<span class="span-none">no coverage</span>';
      }
      html += '<div class="gop-compact-card">' +
        '<div class="gop-compact-head">' +
          '<div class="gop-compact-act-id">' +
            '<span class="gop-act-badge gop-ab-lg gop-ab-' + ar.cls + '">' + ar.icon + ' ' + _esc(ar.label) + ' System</span>' +
            '<button type="button" class="btn-row-preview" data-open-anatomy-temp="' + simBand + '" data-open-anatomy-act="' + ar.key + '" title="Preview Layering Anatomy for ' + _esc(ar.label) + '" aria-label="Preview Layering Anatomy for ' + _esc(ar.label) + '"><span aria-hidden="true">🥼</span></button>' +
          '</div>' +
          '<div class="compact-span-badge"><span class="span-lbl">Span:</span><span class="span-gradient-track">' + spanLabel + '</span></div>' +
        '</div>' +
        '<div class="gop-compact-layers">';
      for (var c = 0; c < cat.cols.length; c++) {
        var col = cat.cols[c];
        var items = [];
        for (var i = 0; i < viewItems.length; i++) {
          var vi = viewItems[i];
          if (vi.layer === col.key && (ar.key === 'any' || vi.act.indexOf('any') !== -1 || vi.act.indexOf(ar.key) !== -1)) items.push(vi);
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
        // Band-filter suggestions like the table matrix does: the compact
        // row lives at the simulator band (simBand), so a warm row must
        // suggest warm gear (Sun Hoody), not the cold catalog — otherwise
        // every temperature row would dump the full catalog.
        for (var s = 0; s < ss.length; s++) {
          if (ss[s].layer === col.key && _searchOk(ss[s]) && _matchesSug(ss[s], simBand, ar.key)) suggs.push(ss[s]);
        }
        var chipsHtml = '';
        if (_mode === 'ultralight') {
          var best = _lightestOf(items) || _lightestOf(suggs);
          if (best) chipsHtml = _ultraChipHtml(best, cat.icon, items.indexOf(best) === -1, false);
        } else {
          for (var k = 0; k < items.length; k++) chipsHtml += _compactChipHtml(items[k], cat.icon);
          if (_mode === 'recommended') for (var r3 = 0; r3 < reuse.length; r3++) chipsHtml += _reuseChipHtml(reuse[r3], cat.icon);
          if (_mode === 'recommended' && !items.length && !reuse.length) for (var s2 = 0; s2 < suggs.length; s2++) chipsHtml += _sugChipHtml(suggs[s2], cat.icon);
        }
        // One ctx entry per layer row → the "+" opens the same assign picker
        // (assigning edits the closet item's best-for fields, matrix included).
        // data-gop-cell gives the picker its attach anchor, mirroring the
        // matrix cells.
        var cellKey = simBand + '|' + ar.key + '|' + col.key;
        var ctxIdx = _matrixCtx.length;
        _matrixCtx.push({ layer: col.key, tempKey: simBand, actKey: ar.key, cellKey: cellKey });
        // Show Gaps off → no red missing tint and no ⚠️ label (gap info hidden).
        var rowStyle = (!_showGaps || items.length) ? '' : ' style="--row-color:var(--gop-red)"';
        html += '<div class="gop-compact-layer-row" data-gop-cell="' + _escAttr(cellKey) + '"' + rowStyle + '>' +
          '<div class="gop-compact-layer-lead"><span class="gop-layer-ico">' + col.ico + '</span><span>' + _esc(col.label) + '</span></div>' +
          '<div class="gop-compact-layer-chips">' +
            (chipsHtml ? '<span class="gop-cell-chips">' + chipsHtml + '</span>' : '') +
            (_showGaps && !chipsHtml ? '<span class="gop-compact-missing">⚠️ Missing gear for ' + _esc(col.label) + '</span>' : '') +
            '<button type="button" class="btn-cell-add" data-m-add="' + ctxIdx + '" title="Add item to ' + _esc(col.label) + '" aria-label="Add item to ' + _escAttr(col.label) + '">+</button>' +
          '</div>' +
        '</div>';
      }
      html += '</div></div>';
    }
    return html;
  }

  function _coverageParts() {
    var catKey = _activeCat;
    var filtered = _activeAct !== 'all';
    var actLbl = filtered ? _actDisplay(_activeAct) : '';
    var actIcon = ACT_BASE_ICONS[_activeAct] || '📍';
    var out = { strip: '', next: '' };

    if (_isKit(catKey)) {
      var missing = _kitMissing(catKey);
      out.next = missing.length
        ? '⚡ <strong>' + _esc(catKey) + '</strong> — add missing kit: <strong class="gop-next-missing">' + _esc(missing.join(' · ')) + '</strong>'
        : '✓ <strong>' + _esc(catKey) + '</strong> kit complete — nothing to add.';
      return out;
    }

    var stripHtml = '';
    for (var t = 0; t < TEMPS.length; t++) {
      var tr = TEMPS[t];
      var st, mark, hint;
      if (filtered) {
        var fr = _coverageFraction(catKey, tr.key, _activeAct);
        st = _coverageState(catKey, tr.key, _activeAct);
        mark = STATE_MARK[st];
        hint = fr.satisfied + ' of ' + fr.total + ' layers present';
      } else {
        // Worst-case intersection (v3 mockup semantics): a band is only
        // "covered" when EVERY activity has a full set; the mark shows the
        // n/4 count so hikers don't read cycling kit as winter-ready.
        var covCount = 0;
        for (var a = 0; a < _ACTS.length; a++) if (_coverageState(catKey, tr.key, _ACTS[a].key) === 'covered') covCount++;
        st = covCount === _ACTS.length ? 'covered' : covCount > 0 ? 'partial' : 'gap';
        mark = covCount + '/' + _ACTS.length;
        hint = covCount + ' of ' + _ACTS.length + ' activities dialed';
      }
      stripHtml += '<span class="gop-heat-seg gop-heat-seg--' + st + '" title="' + _esc(tr.label) + ' — ' + STATE_LABEL[st] + ' — ' + hint + '">' +
        '<span class="gop-heat-seg-lbl">' + _esc(tr.label) + '</span>' +
        '<span class="gop-heat-seg-mark">' + mark + '</span></span>';
    }
    out.strip = stripHtml;

    var n = _heroNextLine(catKey);
    var scope = filtered ? (actIcon + ' ' + actLbl).trim() : catKey;
    if (n.missing.length) {
      out.next = '⚡ <strong>' + _esc(scope) + '</strong> — to cover <strong>' + _esc(n.temp.label) + '</strong>, add: <strong class="gop-next-missing">' + _esc(n.missing.join(' · ')) + '</strong>';
    } else {
      out.next = '✓ <strong>' + _esc(scope) + '</strong> fully covered down to <strong>' + _esc(n.temp.label) + '</strong> — nothing to add.';
    }
    return out;
  }

  function _condensedHtml() {
    // Glanceable version of the full panel: brand, live coverage insight +
    // heatstrip for the active category, a tappable category rail, and the
    // open-full CTA. Mirrors the full view's hero language so the two match.
    var cov = _coverageParts();
    var chips = '';
    for (var o = 0; o < TAXONOMY.ORDER.length; o++) {
      var key = TAXONOMY.ORDER[o];
      var cat = CATS[key];
      var filled = _countFilled(key, 'all');
      var total = TEMPS.length * _ACTS.length * cat.cols.length;
      var pct = total ? Math.round((filled / total) * 100) : 0;
      chips += '<button type="button" class="gop-cond-cat' + (key === _activeCat ? ' active' : '') + '" data-gop-cat="' + _esc(key) + '" style="--cat-c:' + cat.color + '" title="' + _esc(key) + ' — ' + cat.items.length + ' item' + (cat.items.length === 1 ? '' : 's') + '">' +
        '<span class="gop-ico">' + cat.icon + '</span>' +
        '<span class="gop-nm">' + _esc(key) + '</span>' +
        '<span class="gop-cnt">' + cat.items.length + '</span>' +
        '<span class="gop-fill" style="width:' + Math.max(pct, 2) + '%"></span>' +
      '</button>';
    }
    var covBlock = '';
    if (_showGaps) {
      covBlock = '<div class="gop-cond-cov">' +
        '<div class="gop-cond-insight">💡 <span id="gop-cond-next">' + cov.next + '</span></div>' +
        '<div class="gop-cond-heatstrip"' + (_isKit(_activeCat) ? ' hidden' : '') + '>' + cov.strip + '</div>' +
      '</div>';
    }
    return '<div class="gop-condensed">' +
      '<div class="gop-cond-head">' +
        '<div class="gop-cond-ico" aria-hidden="true">⚡</div>' +
        '<div class="gop-cond-title-group">' +
          '<div class="gop-cond-title">Gear Optimizer</div>' +
          '<div class="gop-cond-sub">Temperature × activity matrix, derived live from your Gear Closet</div>' +
        '</div>' +
      '</div>' +
      covBlock +
      '<div class="gop-cond-cats">' + chips + '</div>' +
      '<button type="button" id="gop-open-full" class="gop-cond-open">Open Full Matrix ⛶</button>' +
    '</div>';
  }

  // One simulator picker option — icon + title + description column, matching
  // the v3 mockup's sim-opt-card hierarchy (the flat two-span version was
  // unstyled). extraAttrs carries the data-weather-opt / data-style-opt /
  // data-act-opt wiring attributes.
  function _simOptHtml(extraAttrs, ico, title, desc, active) {
    return '<button type="button" class="sim-opt-card' + (active ? ' active' : '') + '" ' + extraAttrs + '>' +
      '<span class="sim-opt-ico" aria-hidden="true">' + ico + '</span>' +
      '<span class="sim-opt-body"><strong class="sim-opt-title">' + _esc(title) + '</strong><span class="sim-opt-desc">' + _esc(desc) + '</span></span>' +
    '</button>';
  }

  // Activity picker rows — derived from the CANONICAL GearKit activity
  // vocabulary (actMeta: icon + label + sub-activity name + description),
  // so the picker can never drift from the pack's activity handling or the
  // closet's chips. Previously each row's icon/label/sub/desc were hardcoded
  // inline here. Falls back to the legacy literals when GearKit is absent.
  function _activityOptionsHtml() {
    var out = '';
    var order = ['hiking', 'walk', 'running', 'cycling'];
    for (var a = 0; a < order.length; a++) {
      var meta = (GK && typeof GK.actMeta === 'function') ? GK.actMeta(order[a]) : null;
      if (!meta) {
        // No GearKit — legacy literals (same content as before).
        var legacy = {
          hiking: { ico: '🏔️', label: 'Hiking', sub: 'Hiking / Trek', desc: 'Multi-day trails & mountain routes' },
          walk: { ico: '🚶', label: 'Walk', sub: 'Casual Walk', desc: 'Easy day walks & town strolls' },
          running: { ico: '🏃', label: 'Running', sub: 'Trail Running', desc: 'Fast light running kits' },
          cycling: { ico: '🚴', label: 'Cycling', sub: 'Bikepacking / Cycle', desc: 'Bike touring & commuting' }
        }[order[a]] || { ico: '📍', label: order[a], sub: order[a], desc: '' };
        meta = { key: order[a], icon: legacy.ico, label: legacy.label, sub: legacy.sub, desc: legacy.desc, color: '' };
      }
      var tintAttr = meta.color ? ' style="--act-c:' + meta.color + ';"' : '';
      out += _simOptHtml('data-act-opt="' + _escAttr(meta.key) + '" data-act-ico="' + _escAttr(meta.icon) + '" data-act-label="' + _escAttr(meta.label) + '"' + tintAttr,
        meta.icon, meta.sub || meta.label, meta.desc, _activeAct === meta.key);
    }
    return out;
  }

  function _renderSimulatorDrawer() {
    var totalSlots = 0;
    var coveredSlots = 0;
    var actsToCheck = _activeAct === 'all' ? _ACTS : [{ key: _activeAct }];
    for (var t = 0; t < TEMPS.length; t++) {
      for (var a = 0; a < actsToCheck.length; a++) {
        totalSlots++;
        var st = _coverageState('Clothing', TEMPS[t].key, actsToCheck[a].key);
        if (st === 'covered') coveredSlots += 1.0;
        else if (st === 'partial') coveredSlots += 0.5;
      }
    }
    var scoreVal = totalSlots > 0 ? Math.round((coveredSlots / totalSlots) * 100) : 100;
    var scoreText = scoreVal >= 90 ? 'Dialed' : scoreVal >= 75 ? 'Good' : scoreVal >= 50 ? 'Partial' : 'Gaps';
    var scoreColor = scoreVal >= 90 ? '#34d399' : scoreVal >= 75 ? '#38bdf8' : scoreVal >= 50 ? '#fbbf24' : '#f87171';
    var strokeDashoffset = Math.round(94.25 * (1 - scoreVal / 100));

    var totalClosetWt = 0;
    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var cat = CATS[TAXONOMY.ORDER[k]];
      for (var i = 0; i < cat.items.length; i++) totalClosetWt += _wtNum(cat.items[i]);
    }
    var baseFactor = _simTripStyle === 'day' ? 0.40 : _simTripStyle === 'multi' ? 0.95 : 0.68;
    if (_simTemp < 0) baseFactor += 0.15;
    else if (_simTemp < 8) baseFactor += 0.08;
    var activeTripWt = Math.round(totalClosetWt * baseFactor);

    var weatherIcons = { clear: '☀️', rain: '🌧️', wind: '💨', snow: '❄️' };
    var weatherLabels = { clear: 'Clear Sky', rain: 'Rain / Deluge', wind: 'High Wind', snow: 'Freezing Snow' };
    var styleIcons = { overnight: '⛺', day: '🎒', multi: '🏔️' };
    var styleLabels = { overnight: 'Overnight', day: 'Day Fastpack', multi: 'Multi-Day Trek' };

    var actLabel = _activeAct === 'all' ? 'All Activities' : _actDisplay(_activeAct);
    var actIcon = ACT_BASE_ICONS[_activeAct] || '🏃';
    var tempDesc = _simTemp <= 0 ? 'Freezing' : _simTemp <= 8 ? 'Chilly' : _simTemp <= 15 ? 'Mild' : 'Warm';
    var ulCls = totalClosetWt < 4500 ? '' : totalClosetWt < 9000 ? ' ul-light' : ' ul-heavy';
    var ulLabel = totalClosetWt < 4500 ? '🟢 Super Ultralight (<4.5kg)' : totalClosetWt < 9000 ? '🟡 Lightweight (<9.0kg)' : '🔴 Traditional (>9.0kg)';

    return '<div class="gop-sim-drawer" id="trip-simulator-drawer"' + (_simEnabled ? '' : ' hidden') + '>' +
      '<div class="sim-header">' +
        '<div class="sim-title">' +
          '<span>🎯 Live Trip Simulator</span>' +
          '<button type="button" class="gop-mcp-close" id="btn-close-sim-drawer" title="Close Simulator" aria-label="Close">✕</button>' +
        '</div>' +
        '<div class="sim-metrics-cluster">' +
          '<div class="metric-card">' +
            '<div class="metric-gauge">' +
              '<svg viewBox="0 0 36 36"><circle class="bg-circle" cx="18" cy="18" r="15"/><circle class="val-circle" id="radial-gauge-circle" cx="18" cy="18" r="15" style="stroke:' + scoreColor + '; stroke-dashoffset:' + strokeDashoffset + ';"/></svg>' +
              '<span class="metric-gauge-text" id="radial-gauge-val" style="color:' + scoreColor + '">' + scoreVal + '%</span>' +
            '</div>' +
            '<div class="metric-info">' +
              '<span class="metric-lbl">Score</span>' +
              '<span class="metric-val" id="metric-score-text" style="color:' + scoreColor + '">' + scoreText + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="metric-card">' +
            '<div class="metric-info">' +
              '<span class="metric-lbl">Active Pack Weight</span>' +
              '<span class="metric-val" id="sim-pack-weight">' + (activeTripWt / 1000).toFixed(2) + ' kg</span>' +
            '</div>' +
          '</div>' +
          '<div class="ul-badge' + ulCls + '" title="Closet weight classification (total of all gear)"><span>' + ulLabel + '</span></div>' +
          '<div class="metric-card metric-delta-card" id="auto-opt-delta-box" hidden>' +
            '<div class="metric-info">' +
              '<span class="metric-lbl">Optimization Delta</span>' +
              '<span class="metric-val" id="auto-opt-delta-val" style="font-size:12px; color:#34d399;">Active Load Dialed</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sim-pills-row">' +
        '<div class="sim-pill-wrap">' +
          '<button type="button" class="sim-param-pill" id="pill-temp"><span class="pill-ico">🌡️</span><span class="pill-lbl">Temp:</span><span class="pill-val" id="pill-temp-val">' + _simTemp + '°C (' + tempDesc + ')</span><span class="pill-caret">▼</span></button>' +
          '<div class="sim-popover-picker" id="picker-temp">' +
            '<div class="sim-pop-head"><span>Set Forecast Temperature</span><span class="sim-temp-display" id="picker-temp-display">' + _simTemp + '°C (' + tempDesc + ')</span></div>' +
            '<div class="sim-slider-wrap"><input type="range" class="sim-slider" id="sim-temp-slider" min="-10" max="30" value="' + _simTemp + '" step="1"/></div>' +
            '<div class="pop-quick-presets">' +
              '<button type="button" class="preset-btn" data-preset-temp="-5">🏔️ -5°C Deep Freeze</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="0">🧊 0°C Freezing</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="5">🥶 5°C Chilly Spring</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="10">🌤️ 10°C Mild Alpine</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="18">☀️ 18°C Warm Summer</button>' +
              '<button type="button" class="preset-btn" data-preset-temp="25">🔥 25°C Heatwave</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sim-pill-wrap">' +
          '<button type="button" class="sim-param-pill" id="pill-weather"><span class="pill-ico" id="pill-weather-ico">' + (weatherIcons[_simWeather] || '☀️') + '</span><span class="pill-lbl">Weather:</span><span class="pill-val" id="pill-weather-val">' + (weatherLabels[_simWeather] || 'Clear') + '</span><span class="pill-caret">▼</span></button>' +
          '<div class="sim-popover-picker" id="picker-weather">' +
            '<div class="sim-pop-head"><span>Forecast Weather</span></div>' +
            '<div class="sim-picker-options">' +
              _simOptHtml('data-weather-opt="clear" data-weather-ico="☀️" data-weather-label="Clear Sky"', '☀️', 'Clear & Dry', 'Standard base + sun protection', _simWeather === 'clear') +
              _simOptHtml('data-weather-opt="rain" data-weather-ico="🌧️" data-weather-label="Rain / Deluge"', '🌧️', 'Active Rain / Wet', 'Requires a waterproof shell &amp; pack liner', _simWeather === 'rain') +
              _simOptHtml('data-weather-opt="wind" data-weather-ico="💨" data-weather-label="High Wind"', '💨', 'High Wind (&gt;35 km/h)', 'Requires a breathable windshell &amp; buff', _simWeather === 'wind') +
              _simOptHtml('data-weather-opt="snow" data-weather-ico="❄️" data-weather-label="Freezing Snow"', '❄️', 'Snow & Frost', 'Requires a high-loft puffy &amp; gloves', _simWeather === 'snow') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sim-pill-wrap">' +
          '<button type="button" class="sim-param-pill" id="pill-style"><span class="pill-ico" id="pill-style-ico">' + (styleIcons[_simTripStyle] || '⛺') + '</span><span class="pill-lbl">Trip Style:</span><span class="pill-val" id="pill-style-val">' + (styleLabels[_simTripStyle] || 'Overnight') + '</span><span class="pill-caret">▼</span></button>' +
          '<div class="sim-popover-picker" id="picker-style">' +
            '<div class="sim-pop-head"><span>Select Trip Style</span></div>' +
            '<div class="sim-picker-options">' +
              _simOptHtml('data-style-opt="overnight" data-style-ico="⛺" data-style-label="Overnight"', '⛺', 'Overnight', 'Standard pack — sleep &amp; shelter included', _simTripStyle === 'overnight') +
              _simOptHtml('data-style-opt="day" data-style-ico="🎒" data-style-label="Day Fastpack"', '🎒', 'Day Fastpack', 'No sleep/shelter — lightest possible pack', _simTripStyle === 'day') +
              _simOptHtml('data-style-opt="multi" data-style-ico="🏔️" data-style-label="Multi-Day Trek"', '🏔️', 'Multi-Day Trek', 'Extra food &amp; fuel for longer routes', _simTripStyle === 'multi') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sim-pill-wrap"' + (_activitiesPluginEnabled() ? '' : ' hidden') + '>' +
          '<button type="button" class="sim-param-pill" id="pill-act"><span class="pill-ico" id="pill-act-ico">' + actIcon + '</span><span class="pill-lbl">Activity:</span><span class="pill-val" id="pill-act-val">' + _esc(actLabel) + '</span><span class="pill-caret">▼</span></button>' +
          '<div class="sim-popover-picker" id="picker-act">' +
            '<div class="sim-pop-head"><span>Select Activity</span></div>' +
            '<div class="sim-picker-options">' +
              _simOptHtml('data-act-opt="all" data-act-ico="🎯" data-act-label="All Activities"', '🎯', 'All Activities', 'Show the whole coverage matrix', _activeAct === 'all') +
              (_activitiesPluginEnabled()
                ? _activityOptionsHtml()
                : '') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div style="margin-left:auto; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">' +
          '<button type="button" class="btn-pack-summary" id="btn-open-sim-pack"><span>🎒 Pack Summary</span></button>' +
          '<button type="button" class="btn-anatomy-preview" id="btn-open-sim-anatomy"><span>🥼 Layering Anatomy</span></button>' +
          '<button type="button" class="btn-pack-summary" id="btn-auto-optimize" style="border-color:#34d399; color:#34d399;"><span>⚡ Auto-Optimize Kit</span></button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _renderAnatomyModal() {
    // Plugin off → the whole matrix is 'any activity', so the modal matches
    // on temperature alone.
    var targetAct = _activitiesPluginEnabled() ? (_anatomyAct || 'hiking') : 'any';
    var matchedTemp = _tempByKey(_anatomyTemp) || TEMPS[3];
    var weatherLabel = _simWeather.toUpperCase();

    var items = CATS['Clothing'].items.filter(function (i) { return _matches(i, matchedTemp.key, targetAct); });
    var baseItems = items.filter(function (i) { return i.layer === 'active'; });
    var midItems = items.filter(function (i) { return i.layer === 'static'; });
    var shellItems = items.filter(function (i) { return i.layer === 'shell'; });
    var bottomItems = items.filter(function (i) { return i.layer === 'bottom'; });
    var sockItems = items.filter(function (i) { return i.layer === 'socks'; });
    var shoeItems = items.filter(function (i) { return i.layer === 'shoes'; });
    var accItems = items.filter(function (i) { return i.layer === 'acc' || i.layer === 'gloves'; });

    var baseText = baseItems.map(function(i){ return i.name; }).join(', ') || 'None equipped';
    var midText = midItems.map(function(i){ return i.name; }).join(', ') || (_simTemp <= 8 ? 'Missing Midlayer!' : 'Not needed');
    var shellText = shellItems.map(function(i){ return i.name; }).join(', ') || (_simWeather === 'rain' ? '⚠️ Missing 20k Hardshell!' : 'Not needed');
    var bottomText = bottomItems.map(function(i){ return i.name; }).join(', ') || 'None equipped';
    var feetText = (sockItems.concat(shoeItems)).map(function(i){ return i.name; }).join(', ') || 'None equipped';
    var headText = accItems.map(function(i){ return i.name; }).join(', ') || 'Standard Buff / Beanie';

    var isRain = _simWeather === 'rain' || _simWeather === 'snow';
    var isWind = _simWeather === 'wind';
    var torsoHighlight = isRain || isWind ? ' weather-highlight' : '';

    var bandChips = '';
    for (var t = 0; t < TEMPS.length; t++) {
      var active = TEMPS[t].key === matchedTemp.key ? ' active' : '';
      bandChips += '<button type="button" class="preset-btn' + active + '" data-anatomy-band="' + TEMPS[t].key + '">' + TEMPS[t].icon + ' ' + _esc(TEMPS[t].label) + '</button>';
    }

    return '<div class="gop-anatomy-modal-overlay" id="anatomy-modal" hidden>' + _anatomyModalCardHtml() + '</div>';
  }

  // The modal CARD (header + body + footer) only — band-chip switching
  // re-renders this in place so the overlay stays mounted and its entrance
  // animation never replays (the old full-panel refresh destroyed + rebuilt
  // the whole modal on every band change, which flickered).
  function _anatomyModalCardHtml() {
    var matchedTemp = _tempByKey(_anatomyTemp) || TEMPS[3];
    var targetAct = _activitiesPluginEnabled() ? (_anatomyAct || 'hiking') : 'any';
    var weatherLabel = _simWeather.toUpperCase();
    var items = CATS['Clothing'].items.filter(function (i) { return _matches(i, matchedTemp.key, targetAct); });
    var baseItems = items.filter(function (i) { return i.layer === 'active'; });
    var midItems = items.filter(function (i) { return i.layer === 'static'; });
    var shellItems = items.filter(function (i) { return i.layer === 'shell'; });
    var bottomItems = items.filter(function (i) { return i.layer === 'bottom'; });
    var sockItems = items.filter(function (i) { return i.layer === 'socks'; });
    var shoeItems = items.filter(function (i) { return i.layer === 'shoes'; });
    var accItems = items.filter(function (i) { return i.layer === 'acc' || i.layer === 'gloves'; });
    var baseText = baseItems.map(function (i) { return i.name; }).join(', ') || 'None equipped';
    var midText = midItems.map(function (i) { return i.name; }).join(', ') || (_simTemp <= 8 ? 'Missing Midlayer!' : 'Not needed');
    var shellText = shellItems.map(function (i) { return i.name; }).join(', ') || (_simWeather === 'rain' ? '⚠️ Missing 20k Hardshell!' : 'Not needed');
    var bottomText = bottomItems.map(function (i) { return i.name; }).join(', ') || 'None equipped';
    var feetText = (sockItems.concat(shoeItems)).map(function (i) { return i.name; }).join(', ') || 'None equipped';
    var headText = accItems.map(function (i) { return i.name; }).join(', ') || 'Standard Buff / Beanie';
    var isRain = _simWeather === 'rain' || _simWeather === 'snow';
    var isWind = _simWeather === 'wind';
    var torsoHighlight = isRain || isWind ? ' weather-highlight' : '';
    var bandChips = '';
    for (var t = 0; t < TEMPS.length; t++) {
      var active = TEMPS[t].key === matchedTemp.key ? ' active' : '';
      bandChips += '<button type="button" class="preset-btn' + active + '" data-anatomy-band="' + TEMPS[t].key + '">' + TEMPS[t].icon + ' ' + _esc(TEMPS[t].label) + '</button>';
    }
    return '<div class="anatomy-modal">' +
      '<div class="anatomy-modal-header">' +
        '<div class="anatomy-modal-title">' +
          '<span>🥼 Simulated Layering Anatomy</span>' +
          '<span class="summary-condition-badge">' + matchedTemp.label + ' · ' + _actDisplay(targetAct) + ' · ' + weatherLabel + '</span>' +
        '</div>' +
        '<button type="button" class="gop-mcp-close" id="btn-close-anatomy-modal">✕</button>' +
      '</div>' +
      '<div class="anatomy-modal-body">' +
        '<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">' +
          '<span style="font-size:10.5px; font-weight:800; text-transform:uppercase; color:var(--text-secondary,#94a3b8);">Switch Temperature Band:</span>' +
          bandChips +
        '</div>' +
        '<div class="anatomy-mannequin-grid">' +
          '<div class="mannequin-column">' +
            '<div class="mannequin-diagram">' +
              '<div class="body-zone zone-head"><span class="body-zone-title">Head &amp; Neck</span><span class="body-zone-items">' + _esc(headText) + '</span></div>' +
              '<div class="body-zone zone-torso' + torsoHighlight + '">' +
                '<span class="body-zone-title">Torso &amp; Core' + (isRain ? ' (🌧️ 20,000mm DWR)' : isWind ? ' (💨 0 CFM Windblock)' : '') + '</span>' +
                '<span class="body-zone-items">' + _esc(baseText + ' ➔ ' + midText + ' ➔ ' + shellText) + '</span>' +
              '</div>' +
              '<div class="body-zone zone-legs"><span class="body-zone-title">Lower Body</span><span class="body-zone-items">' + _esc(bottomText) + '</span></div>' +
              '<div class="body-zone zone-feet"><span class="body-zone-title">Feet &amp; Trail</span><span class="body-zone-items">' + _esc(feetText) + '</span></div>' +
            '</div>' +
          '</div>' +
          '<div class="thermal-prog-stack">' +
            '<div class="thermal-layer-row"><div style="display:flex; align-items:center; gap:10px;"><span class="thermal-order-badge">1</span><div><div style="font-weight:800; color:#fff;">Active Base Layer</div><div style="font-size:11px; color:var(--text-secondary,#94a3b8);">' + _esc(baseText) + '</div></div></div><span style="font-size:10px; font-weight:800; color:#34d399;">Moisture Wicking</span></div>' +
            '<div class="thermal-layer-row"><div style="display:flex; align-items:center; gap:10px;"><span class="thermal-order-badge">2</span><div><div style="font-weight:800; color:#fff;">Mid / Active Insulation</div><div style="font-size:11px; color:var(--text-secondary,#94a3b8);">' + _esc(midText) + '</div></div></div><span style="font-size:10px; font-weight:800; color:#fbbf24;">Thermal Loft</span></div>' +
            '<div class="thermal-layer-row"><div style="display:flex; align-items:center; gap:10px;"><span class="thermal-order-badge">3</span><div><div style="font-weight:800; color:#fff;">Static Parka / Outer Shield</div><div style="font-size:11px; color:var(--text-secondary,#94a3b8);">' + _esc(shellText) + '</div></div></div><span style="font-size:10px; font-weight:800; color:#38bdf8;">' + (isRain ? '🌧️ 20k Hardshell' : isWind ? '💨 0 CFM Windblock' : 'Weather Barrier') + '</span></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="summary-modal-footer">' +
        '<span style="font-size:11px; color:var(--text-secondary,#94a3b8);">Mannequin actively adapts to weather and temperature.</span>' +
        '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-anatomy-modal" style="max-width:120px;">Done</button>' +
      '</div>' +
    '</div>';
  }

  // Swap the modal card's content in place for a new band/activity — keeps
  // the overlay + card elements mounted so neither entrance animation
  // replays and the dialog never flickers (user report). Re-binds the card's
  // buttons since they were recreated.
  function _refreshAnatomyModal() {
    if (!_mountedSlot || !_mountedSlot.querySelector) return;
    var overlay = _mountedSlot.querySelector('#anatomy-modal');
    if (!overlay) return;
    var wasOpen = !overlay.hasAttribute('hidden');
    var card = overlay.querySelector('.anatomy-modal');
    if (!card) return;
    card.innerHTML = _anatomyModalCardHtml();
    if (wasOpen) overlay.removeAttribute('hidden');
    _bindAnatomyModal(overlay);
  }

  // Bind the anatomy modal's internal controls (close / done / band chips).
  // Called on every render AND after each in-place card refresh, because
  // _refreshAnatomyModal re-creates the card's buttons. Band clicks update
  // the modal in place — the dialog stays open, nothing else refreshes.
  function _bindAnatomyModal(overlay) {
    if (!overlay || !overlay.querySelector) return;
    var closeBtn = overlay.querySelector('#btn-close-anatomy-modal');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () { overlay.setAttribute('hidden', ''); });
    }
    var doneBtn = overlay.querySelector('#btn-done-anatomy-modal');
    if (doneBtn) {
      doneBtn.addEventListener('click', function () { overlay.setAttribute('hidden', ''); });
    }
    var bandBtns = overlay.querySelectorAll('[data-anatomy-band]');
    for (var bb = 0; bb < bandBtns.length; bb++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _anatomyTemp = btn.getAttribute('data-anatomy-band');
          _refreshAnatomyModal();
        });
      })(bandBtns[bb]);
    }
  }

  function _renderPackSummaryModal() {
    // The pack list follows the LIVE simulator temperature, not the anatomy
    // band — otherwise the badge (simTemp) and the listed items disagree.
    var matchedTemp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
    var styleDesc = _simTripStyle === 'day' ? 'Day Fastpack' : _simTripStyle === 'multi' ? 'Multi-Day Trek' : 'Overnight';
    var weatherLabel = _simWeather.toUpperCase();
    var actLabel = _activitiesPluginEnabled()
      ? (_activeAct === 'all' ? 'Hiking' : _actDisplay(_activeAct))
      : 'Any Activity';

    var packedWt = 0, wornWt = 0;
    var consWt = _simTripStyle === 'day' ? 500 : _simTripStyle === 'multi' ? 3200 : 1200;
    var sectionsHtml = '';

    for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
      var catKey = TAXONOMY.ORDER[k];
      if (_simTripStyle === 'day' && (catKey === 'Shelter' || catKey === 'Sleep')) continue;
      var cat = CATS[catKey];
      var catItems = cat.items.filter(function (it) {
        if (it.temp.indexOf('any') !== -1) return true;
        return it.temp.indexOf(matchedTemp.key) !== -1;
      });
      if (!catItems.length) continue;

      sectionsHtml += '<div class="summary-cat-section">' +
        '<div class="summary-cat-head">' +
          '<span>' + cat.icon + ' ' + _esc(catKey) + '</span>' +
          '<span style="font-size:10px; color:var(--text-secondary,#94a3b8); font-family:var(--font-mono, monospace);">' + catItems.length + ' items</span>' +
        '</div>' +
        '<div class="summary-cat-items">';

      for (var i = 0; i < catItems.length; i++) {
        var it = catItems[i];
        var role = 'packed';
        if (catKey === 'Clothing') {
          if (['active', 'socks', 'shoes'].indexOf(it.layer) !== -1) role = 'worn';
          else if (it.layer === 'bottom' && _simTemp > 10) role = 'worn';
          else if (it.layer === 'shell' && (_simWeather === 'rain' || _simWeather === 'snow')) role = 'worn';
        } else if (catKey === 'Cook & Hydration') {
          if (it.layer === 'food' || it.layer === 'bottle') role = 'consumable';
        } else if (catKey === 'Essentials') {
          if (it.layer === 'sun' || it.name.toLowerCase().indexOf('inreach') !== -1) role = 'worn';
        }

        var wt = _wtNum(it);
        if (role === 'packed') packedWt += wt;
        else if (role === 'worn') wornWt += wt;
        else if (role === 'consumable') consWt += wt;

        var col = (LAYER_COLS[it.layer] || NO_ENTRY).label || it.layer;

        sectionsHtml += '<div class="summary-item-row">' +
          '<div class="sum-item-left">' +
            '<span>' + (it.icon || cat.icon) + '</span>' +
            '<div><span style="font-weight:750; color:#fff;">' + _esc(it.name) + '</span> <span style="font-size:10px; color:var(--text-secondary,#94a3b8);">(' + _esc(col) + ')</span></div>' +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:8px;">' +
            '<span class="sum-role-badge role-' + role + '">' + role + '</span>' +
            '<span style="font-family:var(--font-mono, monospace); font-size:11px; font-weight:700; color:var(--text-secondary,#94a3b8); min-width:45px; text-align:right;">' + _esc(it.wt) + '</span>' +
          '</div>' +
        '</div>';
      }

      sectionsHtml += '</div></div>';
    }

    var totalWt = packedWt + wornWt + consWt;

    return '<div class="gop-pack-summary-overlay" id="pack-summary-modal" hidden>' +
      '<div class="pack-summary-modal">' +
        '<div class="summary-modal-header">' +
          '<div class="summary-modal-title">' +
            '<span>🎒 Simulated Trip Pack Summary</span>' +
            '<span class="summary-condition-badge" id="sum-modal-condition">' + _simTemp + '°C · ' + _esc(actLabel) + ' · ' + weatherLabel + ' · ' + styleDesc + '</span>' +
          '</div>' +
          '<button type="button" class="gop-mcp-close" id="btn-close-pack-summary">✕</button>' +
        '</div>' +
        '<div class="summary-metrics-ribbon">' +
          '<div class="summary-metric-box"><span class="sum-metric-lbl">🎒 Packed in Bag</span><span class="sum-metric-val" id="sum-modal-packed-wt">' + (packedWt / 1000).toFixed(2) + ' kg</span></div>' +
          '<div class="summary-metric-box"><span class="sum-metric-lbl">👕 Worn Active</span><span class="sum-metric-val" id="sum-modal-worn-wt">' + (wornWt / 1000).toFixed(2) + ' kg</span></div>' +
          '<div class="summary-metric-box"><span class="sum-metric-lbl">💧 Consumables</span><span class="sum-metric-val" id="sum-modal-cons-wt">' + (consWt / 1000).toFixed(2) + ' kg</span></div>' +
          '<div class="summary-metric-box" style="background:rgba(34,211,238,0.1); border-color:rgba(34,211,238,0.3);"><span class="sum-metric-lbl" style="color:var(--accent,#22d3ee);">⚖️ Total Trip Weight</span><span class="sum-metric-val" id="sum-modal-total-wt" style="color:var(--accent,#22d3ee);">' + (totalWt / 1000).toFixed(2) + ' kg</span></div>' +
        '</div>' +
        '<div class="summary-modal-body" id="summary-modal-items-list">' + sectionsHtml + '</div>' +
        '<div class="summary-modal-footer">' +
          '<div style="display:flex; gap:8px;">' +
            '<button type="button" class="gop-mcp-btn" id="btn-print-pack-summary" style="max-width:130px;">🖨️ Print / PDF</button>' +
            '<button type="button" class="gop-mcp-btn" id="btn-copy-checklist" style="max-width:140px;">📋 Copy Checklist</button>' +
          '</div>' +
          '<button type="button" class="gop-mcp-btn gop-mcp-btn--primary" id="btn-done-pack-summary" style="max-width:100px;">Done</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }

  function _fullHtml() {
    var kit = _isKit(_activeCat);
    var filtered = _activeAct !== 'all';
    var cov = _coverageParts();

    var actsChips = '<span class="gop-lbl">Activity</span>';
    actsChips += '<button type="button" class="gop-act-chip' + (_activeAct === 'all' ? ' active' : '') + '" data-gop-act="all">🌐 All</button>';
    for (var a = 0; a < _ACTS.length; a++) {
      var ar = _ACTS[a];
      actsChips += '<button type="button" class="gop-act-chip' + (_activeAct === ar.key ? ' active' : '') + '" data-gop-act="' + _escAttr(ar.key) + '">' + ar.icon + ' ' + _esc(ar.label) + '</button>';
    }

    var overflowHtml = '<div class="gop-overflow-wrap" id="gop-overflow-wrap">' +
      '<button type="button" class="gop-overflow-btn" id="gop-overflow-btn" aria-haspopup="true" aria-expanded="false" title="View options" aria-label="View options">⋯</button>' +
      '<div class="gop-overflow-popover" id="gop-overflow-popover" role="menu" hidden>' +
        '<div class="gop-ov-section">' +
          '<div class="gop-ov-section-label">Optimization Mode</div>' +
          '<div class="gop-ov-row">' +
            '<button type="button" class="gop-ov-chk' + (_mode === 'manual' ? ' active' : '') + '" data-mode="manual" role="menuitemradio" aria-checked="' + (_mode === 'manual') + '">🖐️ Manual</button>' +
            '<button type="button" class="gop-ov-chk' + (_mode === 'recommended' ? ' active' : '') + '" data-mode="recommended" role="menuitemradio" aria-checked="' + (_mode === 'recommended') + '">✨ Recommended</button>' +
            '<button type="button" class="gop-ov-chk' + (_mode === 'ultralight' ? ' active' : '') + '" data-mode="ultralight" role="menuitemradio" aria-checked="' + (_mode === 'ultralight') + '">🪶 Ultralight</button>' +
          '</div>' +
          '<div class="gop-ov-hint">Manual: your closet only · Recommended: adds suggestions + reuse · Ultralight: one lightest pick per layer</div>' +
        '</div>' +
        '<div class="gop-ov-section">' +
          '<div class="gop-ov-section-label">View Layout</div>' +
          '<div class="gop-ov-row">' +
            '<button type="button" class="gop-ov-chk' + (_viewMode === 'table' ? ' active' : '') + '" data-view="table">📋 Full Matrix</button>' +
            '<button type="button" class="gop-ov-chk' + (_viewMode === 'compact' ? ' active' : '') + '" data-view="compact">📏 Compact Spans</button>' +
          '</div>' +
        '</div>' +
        '<div class="gop-ov-section">' +
          '<div class="gop-ov-section-label">Trip Simulation</div>' +
          '<div class="gop-ov-row">' +
            '<button type="button" class="gop-ov-chk' + (_simEnabled ? ' active' : '') + '" id="gop-sim-toggle">🎯 Live Simulator (' + (_simEnabled ? 'ON' : 'OFF') + ')</button>' +
          '</div>' +
        '</div>' +
        '<div class="gop-ov-section">' +
          '<div class="gop-ov-section-label">Matrix Guides</div>' +
          '<div class="gop-ov-row">' +
            '<button type="button" class="gop-ov-chk' + (_showGaps ? ' active' : '') + '" id="gop-gaps-toggle">👁️ Show Gaps (' + (_showGaps ? 'ON' : 'OFF') + ')</button>' +
            '<button type="button" class="gop-ov-chk' + (_showRequiredBadges ? ' active' : '') + '" id="gop-req-toggle">🏷️ Required Slot Badges (' + (_showRequiredBadges ? 'ON' : 'OFF') + ')</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

    var html = '<div class="gop-hero-zone">' +
      '<div class="gop-hero">' +
        '<div class="gop-hero-top">' +
          '<div class="gop-hero-brand">' +
            '<div class="gop-hero-ico" aria-hidden="true">⚡</div>' +
            '<div class="gop-hero-title-group">' +
              '<div class="gop-hero-title">Gear Optimizer</div>' +
              '<div class="gop-hero-subtitle">Multi-season layering matrix &amp; adaptive gap solver</div>' +
            '</div>' +
          '</div>' +
          '<div class="gop-hero-actions">' + overflowHtml + '</div>' +
        '</div>' +
        '<div class="gop-hero-cov" id="gop-hero-cov"' + ((_searchQ || !_showGaps) ? ' hidden' : '') + '>' +
          '<div class="gop-cov-left">' +
            '<span class="gop-cov-bulb" aria-hidden="true">💡</span>' +
            '<span class="gop-cov-insight" id="gop-hero-next">' + cov.next + '</span>' +
          '</div>' +
          '<div class="gop-cov-heatstrip" id="gop-cov-heatstrip"' + (kit ? ' hidden' : '') + '>' + cov.strip + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';

    html += _renderSimulatorDrawer();

    html += '<div class="gop-act-row">' +
      '<span class="gop-act-chips" id="gop-act-chips"' + (kit || !_activitiesPluginEnabled() || !_categoryHasActivities(_activeCat) ? ' hidden' : '') + '>' + actsChips + '</span>' +
      '<div class="gop-search-wrap">' +
        '<input type="search" class="gop-search" id="gop-search" placeholder="🔍 Search gear…" aria-label="Search gear" value="' + _escAttr(_searchQ) + '" />' +
        '<button type="button" class="gop-search-clear" id="gop-search-clear" aria-label="Clear search" title="Clear search"' + (_searchQ ? '' : ' hidden') + '>✕</button>' +
      '</div>' +
      '<div class="gop-filter-wrap" id="gop-filter-wrap">' +
        '<button type="button" class="gop-filter-pill" id="gop-filter-pill" aria-haspopup="true" aria-expanded="false" title="Quick filters" aria-label="Quick filters">⚡ Filters<span class="gop-filter-badge" id="gop-filter-badge"' + (_activeFilters.wildcards || _activeFilters.heavy ? '' : ' hidden') + '>' +
          (Number(!!_activeFilters.wildcards) + Number(!!_activeFilters.heavy)) + '</span></button>' +
        '<div class="gop-filter-menu" id="gop-filter-menu" role="group" aria-label="Quick filters" hidden>' +
          '<div class="gop-filter-item' + (_activeFilters.wildcards ? ' active' : '') + '" data-filter="wildcards" role="checkbox" aria-checked="' + (_activeFilters.wildcards) + '" tabindex="0"><span>✨ Wildcards ("Any")</span><span class="gop-filter-chk">' + (_activeFilters.wildcards ? '☑' : '◻') + '</span></div>' +
          '<div class="gop-filter-item' + (_activeFilters.heavy ? ' active' : '') + '" data-filter="heavy" role="checkbox" aria-checked="' + (_activeFilters.heavy) + '" tabindex="0"><span>⚖️ Heavy (&gt;200g)</span><span class="gop-filter-chk">' + (_activeFilters.heavy ? '☑' : '◻') + '</span></div>' +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="gop-ctx-search" id="gop-ctx-search"' + (_searchQ ? '' : ' hidden') + '>🔍 Search mode — showing matching items only; coverage summary hidden.</div>';

    var modeNoteHtml = '';
    if (!_modeNoteDismissed && !_searchQ) {
      var noteTxt = _mode === 'recommended'
        ? '✨ <strong>Recommended</strong> — auto-fills temperature gaps with expert suggestions; “reuse” chips are closet items that already work here too.'
        : _mode === 'ultralight'
          ? '🪶 <strong>Ultralight</strong> — one lightest pick per layer; any-temp items appear in every row, so the “Any temperature” group is hidden.'
          : '🖐️ <strong>Manual</strong> — your closet only. No suggestions or reuse; every cell shows exactly what you own.';
      modeNoteHtml = '<div class="gop-mode-note" id="gop-mode-note">' + noteTxt +
        '<button type="button" class="gop-note-dismiss" id="gop-note-dismiss" title="Don’t show mode tips again" aria-label="Dismiss mode tips">✕</button></div>';
    }
    html += modeNoteHtml;
    // Single unified legend (user request): merges the badge palette with the
    // old bottom legend's state swatches + actions into ONE strip — the
    // MUST/rec/any/not-in-closet/reuse badge chips plus the covered / partial
    // / gap row states and the cell action glyphs. Colors mirror the badge
    // CSS (red must, yellow rec, blue any, purple not-in-closet, green reuse).
    // The ❄️ cold-relevant badge was removed (user: "we don't use it") — cold
    // relevance already reads from the chip temp-bar gradient.
    html += '<div class="gop-badge-legend" id="gop-badge-legend" aria-label="Legend">' +
      '<span class="gop-bl-item gop-bl-must">&#9888; REQUIRED — essential</span>' +
      '<span class="gop-bl-item gop-bl-rec">&#10022; RECOMMENDED — suggested</span>' +
      '<span class="gop-bl-item gop-bl-any">🔵 any — counts everywhere</span>' +
      '<span class="gop-bl-item gop-bl-missing">&#128683; not in closet</span>' +
      '<span class="gop-bl-item gop-bl-reuse">🟢 reuse — in closet, works here</span>' +
      '<span class="gop-lg"><span class="gop-sw gop-sw-ok"></span> covered</span>' +
      '<span class="gop-lg"><span class="gop-sw gop-sw-par"></span> partial</span>' +
      '<span class="gop-lg"><span class="gop-sw gop-sw-gap"></span> gap</span>' +
      '<span class="gop-lg">➕ assigns · ✕ removes · 🔄 swaps</span>' +
      '<span class="gop-lg">🪶 lightest pick</span>' +
    '</div>';
    html += '<div class="gop-cat-rail" id="gop-cat-rail">' + _catRailHtml() + '</div>';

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

    html += _renderAnatomyModal();
    html += _renderPackSummaryModal();

    html += '<p class="gop-foot-note gop-shortcuts">' +
      '<span class="gop-kbd">Esc</span> close popovers / dialogs' +
      '<span class="gop-kbd-sep"></span>' +
      '<span class="gop-kbd">Enter</span> / <span class="gop-kbd">Space</span> activate focused button' +
    '</p>';
    return html;
  }

  function _buildHtml(props) {
    _mapCloset();
    _ACTS = _activityAxis();
    // No activity axis (plugin off or activity-independent category) → a
    // stale saved activity must not filter the collapsed 'any' matrix down
    // to nothing.
    if (!_activitiesPluginEnabled() || !_categoryHasActivities(_activeCat)) _activeAct = 'all';
    return '<div class="gop-root">' +
      '<div class="sheet-condensed">' + _condensedHtml() + '</div>' +
      '<div class="sheet-full-only">' + _fullHtml() + '</div>' +
      '</div>';
  }

  function _clearGearLibraryCache() {
    try {
      if (typeof window.AppCache !== 'undefined' && window.AppCache && typeof window.AppCache.clear === 'function') {
        window.AppCache.clear('getGearLibraryFull');
      }
    } catch (_) { }
  }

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
        window.globalShowToast('✓ "' + payload.name + '" updated in your Gear Closet.');
      }
      _softRefreshAll();
    }).catch(function (err) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Could not save item edit: ' + ((err && err.message) || err), 'error');
      }
    });
  }

  function _assignItemToCell(mapped, tempKey, actKey) {
    if (!mapped || !mapped.raw) return;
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

  function _swapBestFor(cur, src) {
    var curT = cur.raw.bestForTemp, curA = cur.raw.bestForActivity;
    var srcT = src.raw.bestForTemp, srcA = src.raw.bestForActivity;
    _persistItem(src.raw, { bestForTemp: curT, bestForActivity: curA, silent: true });
    _persistItem(cur.raw, { bestForTemp: srcT, bestForActivity: srcA, silent: true });
    if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('🔄 Swapped "' + src.name + '" and "' + cur.name + '" conditions.');
    }
  }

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
        // Opt-in rich message — highlights the affected surface. Static
        // app text only (no user-controlled values interpolated here).
        messageHtml: 'This deletes the item from your <strong>Gear Closet</strong> — it will no longer appear in the pack list or the optimizer either.',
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

  function _openEditItemModal(raw) {
    if (!raw) return;
    if (typeof window.globalShowEditGearModal !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Gear editor unavailable right now.', 'warning');
      }
      return;
    }
    // Pass the full closet item WITHOUT _forceCreate so the dialog opens in
    // "Edit Gear Item" mode (the same modal as Create New Gear Item, prefilled
    // with the item's data, saving back to the same item).
    window.globalShowEditGearModal(raw, function () {
      _clearGearLibraryCache();
      _refetchClosetAndRefresh();
    });
  }

  // Canonical taxonomy subcategory name for a layer column key (LAYER_COLS
  // maps taxonomy sub → layer key; reverse it so the create-dialog prefill
  // lands on the real subcategory row, e.g. 'socks' → 'Socks').
  function _taxonomySubFor(layerKey) {
    for (var k in LAYER_COLS) {
      if (Object.prototype.hasOwnProperty.call(LAYER_COLS, k) && LAYER_COLS[k].key === layerKey) return k;
    }
    return null;
  }

  function _openNewItemFlow(catKey, tempKey, actKey, layerKey, extra) {
    if (typeof window.globalShowAddGearModalWithPrefilledItem !== 'function') {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Gear editor unavailable right now.', 'warning');
      }
      return;
    }
    var prefill = {
      category: catKey,
      bestForTemp: TEMP_TOKEN_BY_KEY[tempKey] || tempKey,
      bestForActivity: ACT_TOKEN_BY_KEY[actKey] || actKey
    };
    // Suggested-item prefill (a missing-cell suggestion's "Add to Closet"):
    // carry the recommendation's name + typical weight AND its full rated
    // temp/activity span, so the create dialog opens fully populated — the
    // user only reviews and saves. Slot-based "create anything" flows pass
    // no extra and keep the blank-name behavior.
    if (extra) {
      if (extra.name) prefill.name = extra.name;
      if (extra.weight) prefill.weight = extra.weight;
      if (extra.bestForTemp) prefill.bestForTemp = extra.bestForTemp;
      if (extra.bestForActivity) prefill.bestForActivity = extra.bestForActivity;
    }
    // Prefill the layer column too (e.g. create a Socks item right from the
    // Socks column) — the dialog opens with category + subcategory + rated
    // conditions already set.
    var sub = _taxonomySubFor(layerKey);
    if (sub) prefill.subcategory = sub;
    window.globalShowAddGearModalWithPrefilledItem(prefill, function () {
      _clearGearLibraryCache();
      _refetchClosetAndRefresh();
    });
  }

  // Best-effort create-dialog prefill from a SUGGEST entry: the suggested
  // name + its typical grams, plus the full rated temperature/activity span
  // converted to the dialog's token form and ';'-joined so EVERY matching
  // pill lights up (e.g. Trail Pants rated 12–15/15–18/>18 → all three).
  function _suggestPrefill(sug) {
    if (!sug) return {};
    var p = { name: sug.name, weight: parseFloat(String(sug.wt || '')) || 0 };
    if (sug.temp && sug.temp.length) {
      var t = [];
      for (var i = 0; i < sug.temp.length; i++) t.push(TEMP_TOKEN_BY_KEY[sug.temp[i]] || sug.temp[i]);
      p.bestForTemp = t.join(';');
    }
    if (sug.act && sug.act.length) p.bestForActivity = sug.act.join(';');
    return p;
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
    // The cell-hover dialog is the SAME dialog the Gear Pack shows on row
    // hover (user request: "make this shareable") — shared body markup +
    // styles from window.GearItemDetail. Tier badges use the pack's
    // gp-badge classes (unified palette: MUST red, rec yellow, NOT IN CLOSET
    // purple, any blue); the dh-tags row carries the layer label + the item's
    // real tags (like the pack) or the Recommendation chip. The ❄️
    // cold-relevant badge was removed (user: "we don't use it") — cold
    // relevance reads from the chip temp-bar gradient instead.
    var badgeHtml = '';
    var chips = [];
    if (layerLbl) chips.push('<span class="dh-tag">' + _esc(layerLbl) + '</span>');
    if (isSug) {
      badgeHtml += cur.must
        ? '<span class="gp-badge gp-badge-must">REQUIRED — essential</span>'
        : '<span class="gp-badge gp-badge-rec">RECOMMENDED — suggested</span>';
      // Suggestions are by definition not in the closet — first-class purple
      // badge (same as the pack's missing rows).
      badgeHtml += '<span class="gp-badge gp-badge-missing">NOT IN CLOSET</span>';
      chips.push('<span class="dh-tag">Recommendation</span>');
    } else {
      if (cur.temp.indexOf('any') !== -1 || cur.act.indexOf('any') !== -1) {
        badgeHtml += '<span class="gp-badge gp-badge-any">' + _esc(_anyLabel(cur)) + '</span>';
      }
      // Real item tags as dh-tag chips (same as the pack's popover); fall
      // back to the layer chip already added.
      var rawTags = cur.raw && cur.raw.tags;
      if (rawTags) {
        var tArr = Array.isArray(rawTags) ? rawTags : String(rawTags).split(/[,;]/);
        for (var ti = 0; ti < tArr.length && ti < 4; ti++) {
          var tVal = String(tArr[ti] || '').trim();
          if (tVal) chips.push('<span class="dh-tag">' + _esc(tVal) + '</span>');
        }
      }
    }
    var tagsHtml = chips.join('');
    var metaHtml = '';
    if (isSug) {
      if (cur.wt) metaHtml += '<strong>' + _esc(cur.wt) + '</strong>';
      // Purple NOT-IN-CLOSET marker — same signal the pack's missing rows
      // carry, so the popover's missing status reads at a glance.
      metaHtml += '<br><span class="gop-mcp-meta-missing">Not in your closet — add it to use it</span>';
    } else {
      if (cur.wt) metaHtml += '<strong>' + _esc(cur.wt) + '</strong>';
      // Activities render as the canonical color-coded badges (user: the
      // "any activity · 15–18°C" text line — with the escaped &middot;
      // showing literally — is gone; badges carry icon + color). The
      // temperature range lives in the dh-temp chip above.
      var actChips = _actBadgeChips(cur.act);
      if (actChips) metaHtml += '<br><span class="gop-dp-actchips">' + actChips + '</span>';
      metaHtml += '<br>In your closet';
    }
    // Swap is a Full Matrix power action — the compact/condensed view is a
    // glanceable packing surface and must NOT open the Swap Item dialog
    // (user request). Edit/Remove stay available in both views. Buttons use
    // the shared pack-style classes (dla/.swap/.edit/.unpin/.add) so the
    // dialog looks identical; data-pop-action keeps the existing delegation.
    var actions = isSug
      ? '<button type="button" class="add gp-dpa gp-dpa-add" data-pop-action="add">🛒 Add to Closet</button>'
      : (_viewMode === 'table'
          ? '<button type="button" class="swap gp-dpa gp-dpa-swap" data-pop-action="swap">🔄 Swap</button>'
          : '') +
        '<button type="button" class="edit gp-dpa gp-dpa-edit" data-pop-action="edit">✏️ Edit</button>' +
        '<button type="button" class="unpin gp-dpa gp-dpa-remove" data-pop-action="remove">✕ Remove</button>';
    // Full Details opens the item's full Gear Item dialog — the pack's
    // popover carries the same button; here it reuses the Edit flow.
    var fullHtml = isSug ? '' : '<button type="button" class="dh-detail-btn" data-pop-action="full">&#128203; Full Details</button>';
    var closeHtml = '<button type="button" class="dh-close gp-dp-close" data-pop-action="close" aria-label="Close">\u2715</button>';
    var body = (typeof window !== 'undefined' && window.GearItemDetail && typeof window.GearItemDetail.render === 'function')
      ? window.GearItemDetail.render({
          name: name,
          badgeHtml: badgeHtml,
          closeHtml: closeHtml,
          photoHtml: ico,
          url: cur.raw ? (cur.raw.url || cur.raw.imgUrl || '') : '',
          tagsHtml: tagsHtml,
          tempHtml: _tempChipHtml(isSug ? ['any'] : cur.temp),
          metaHtml: metaHtml,
          fullHtml: fullHtml,
          actionsHtml: actions,
        })
      : // Fallback (shared module absent — test sandbox): compact summary.
        '<div class="gop-mcp-head">' +
          '<span class="gop-mcp-title"><span class="gop-mcp-ico">' + ico + '</span><span class="gop-mcp-name">' + _esc(name) + '</span></span>' +
          closeHtml +
        '</div>' +
        '<div class="gop-mcp-tags">' + badgeHtml + '</div>' +
        '<div class="gop-mcp-meta">' + metaHtml.replace(/<br>/g, ' ') + '</div>' +
        (fullHtml ? '<div class="gop-mcp-full">' + fullHtml + '</div>' : '') +
        '<div class="gop-mcp-actions">' + actions + '</div>';
    pop.innerHTML = body;
    _chipPopBind(pop);
  }

  // ═══ Swap Item dialog — modal overlay with closet alternatives ══════════
  // Mirrors the Gear Pack's swap drawer (the rules-based Logic Tuner is
  // retired): picking an alternative exchanges the two items' rated
  // conditions — single source of truth, the items themselves.
  // Closet-swap hook for the Logic Tuner modal (the tuner's own Save writes
  // legacy gear-logic overrides, which the closet-derived matrix ignores).
  // When the tuner is opened from this panel it calls this hook on Save,
  // which swaps the two closet items' rated conditions (bestForTemp /
  // bestForActivity) — the same effect the old swap dialog had, inside the
  // tuner's richer UI. Exposed on window because the tuner modal lives in
  // the shell scope, outside this module.
  function _gopTunerSwap(currentName, selectedName) {
    if (!currentName || !selectedName || currentName === selectedName) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Pick a different item to swap in.', 'warning');
      }
      return;
    }
    var findByName = function (name) {
      for (var c = 0; c < CATS[_activeCat].items.length; c++) {
        var it = CATS[_activeCat].items[c];
        if ((it.name || it.raw && (it.raw.name || it.raw.item)) === name) return it;
      }
      return null;
    };
    var cur = findByName(currentName);
    var src = findByName(selectedName);
    if (!cur || !cur.raw || !src || !src.raw) {
      if (typeof window.globalShowToast === 'function') {
        window.globalShowToast('Could not find both items in your Gear Closet.', 'error');
      }
      return;
    }
    _swapBestFor(cur, src);
  }

  function _openTunerSwap(cur) {
    var layerLbl = _layerLabel(_activeCat, cur.layer) || cur.layer || 'item';
    var range = '';
    if (cur.temp && cur.temp.length) {
      var names = [];
      for (var ti = 0; ti < cur.temp.length; ti++) {
        var tb = _tempByKey(cur.temp[ti]);
        names.push(tb ? tb.label : cur.temp[ti]);
      }
      range = names.join(' / ');
    } else if (_simTemp != null) {
      range = Math.round(_simTemp) + '°C';
    }
    // Bridge to the shell-scoped Logic Tuner modal (legacy component, kept
    // for its swap/add UI). The tuner Save routes through __gopTunerSwap so
    // it persists to the CLOSET, not the retired rule overrides.
    try { window.__gopTunerSwap = _gopTunerSwap; } catch (_) { }
    try { window.__gopTunerClosetMode = true; } catch (_) { }
    var openFn = null;
    try {
      openFn = (window !== window.parent && window.parent && window.parent.openLogicTunerModal)
        ? window.parent.openLogicTunerModal
        : window.openLogicTunerModal;
    } catch (_) { openFn = window.openLogicTunerModal; }
    if (typeof openFn === 'function') {
      openFn('closet', layerLbl, cur.name, {}, range, 'clothing', null, false);
    } else if (typeof window.globalShowToast === 'function') {
      window.globalShowToast('Logic Tuner unavailable in this view.', 'error');
    }
  }
  // Assign dialog target: picks gear for an EMPTY cell — closet items +
  // suggestions for the layer; picking assigns (or creates) instead of
  // swapping. The old swap-item dialog is retired (user request: Swap now
  // opens the Logic Tuner modal in closet mode via _openTunerSwap).
  var _swapAssignCtx = null;

  function _ensureSwapDialog(slot) {
    if (!slot || typeof document === 'undefined') return;
    if (slot.querySelector && slot.querySelector('.gop-swap-overlay')) return;
    var ov = document.createElement('div');
    if (typeof ov.classList.add === 'function') ov.classList.add('gop-swap-overlay');
    else ov.className = 'gop-swap-overlay';
    ov.setAttribute('hidden', '');
    ov.innerHTML =
      '<div class="gop-swap-drawer" role="dialog" aria-modal="true" aria-label="Assign gear">' +
        '<div class="gop-swap-head">' +
          '<span class="gop-swap-title" data-gop-swap-title=""><span class="gop-swap-ico" aria-hidden="true">➕</span>Assign Gear</span>' +
          '<button type="button" class="gop-swap-close" data-gop-swap-close="" aria-label="Close" title="Close">✕</button>' +
        '</div>' +
        '<div class="gop-swap-source">Pick gear for <strong data-gop-swap-source="">&mdash;</strong> <span data-gop-swap-layer="">layer</span></div>' +
        '<div class="gop-swap-options" data-gop-swap-options=""></div>' +
      '</div>';
    // Bind the STATIC close/backdrop handlers exactly once, here at creation:
    // the overlay persists for the panel lifetime, so re-adding them on every
    // open (_bindSwapOptions) would stack duplicate listeners. Only the
    // freshly-rendered option buttons get re-bound per open.
    var closeBtn = ov.querySelector ? ov.querySelector('[data-gop-swap-close]') : null;
    if (closeBtn) {
      closeBtn.addEventListener('click', function (e) {
        if (e) e.preventDefault();
        if (e) e.stopPropagation();
        _closeSwapDialog();
      });
    }
    if (typeof ov.addEventListener === 'function') {
      // Backdrop click closes the dialog (clicks on the drawer bubble up but
      // target !== the overlay element).
      ov.addEventListener('click', function (e) {
        if (e && e.target === ov) _closeSwapDialog();
      });
    }
    slot.appendChild(ov);
  }

  // Empty-cell assign flow: the header reads "Assign gear…", the source line
  // shows the cell's band × activity × layer, and picking a closet item
  // ASSIGNS it to that cell (merges the band × activity into its ratings).
  function _openAssignDialog(ctx) {
    var slot = _mountedSlot;
    if (!slot || !ctx) return;
    _swapAssignCtx = ctx;
    var ov = slot.querySelector ? slot.querySelector('.gop-swap-overlay') : null;
    if (!ov) { _ensureSwapDialog(slot); ov = slot.querySelector ? slot.querySelector('.gop-swap-overlay') : null; }
    if (!ov) return;
    var titleEl = ov.querySelector('[data-gop-swap-title]');
    if (titleEl) titleEl.innerHTML = '<span class="gop-swap-ico" aria-hidden="true">➕</span>Assign gear&hellip;';
    var srcEl = ov.querySelector('[data-gop-swap-source]');
    var tempLbl = _tempByKey(ctx.tempKey);
    if (srcEl) srcEl.textContent = 'Pick gear for ' + (tempLbl ? tempLbl.label : ctx.tempKey) + ' · ' + _actDisplay(ctx.actKey);
    var layerEl = ov.querySelector('[data-gop-swap-layer]');
    if (layerEl) layerEl.textContent = _layerLabel(_activeCat, ctx.layer) || ctx.layer;
    ov.removeAttribute('hidden');
    _renderSwapOptions(ov, { layer: ctx.layer, id: -1, name: '—' });
    try {
      var closeBtn = ov.querySelector('.gop-swap-close');
      if (closeBtn && closeBtn.focus) closeBtn.focus();
    } catch (_) {}
  }

  function _renderSwapOptions(ov, cur) {
    var cat = CATS[_activeCat];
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
      list += '<button type="button" class="gop-compact-pick" data-gop-swap-id="' + cands[c].id + '">' +
        '<span class="gop-c-ico">' + (cands[c].icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(cands[c].name) + '</span><span class="gop-c-wt">' + _esc(cands[c].wt) + '</span></button>';
    }
    for (var s2 = 0; s2 < sugArr.length; s2++) {
      // Suggestions are by definition NOT in the closet — carry the purple
      // NOT-IN-CLOSET badge next to the must/rec badge (user request),
      // mirroring the chip popover.
      list += '<button type="button" class="gop-compact-pick gop-compact-pick--sug" data-gop-swap-sug="' + _esc(sugArr[s2].name) + '">' +
        '<span class="gop-c-badge gop-b-ico ' + (sugArr[s2].must ? 'gop-b-must' : 'gop-b-rec') + '" title="' + (sugArr[s2].must ? 'REQUIRED — essential' : 'RECOMMENDED — suggested') + '">' + (sugArr[s2].must ? '&#9888;' : '&#10022;') + '</span>' +
        '<span class="gop-c-badge gop-b-ico gop-b-missing" title="NOT IN CLOSET">&#128683;</span>' +
        '<span class="gop-c-ico">' + (sugArr[s2].icon || cat.icon) + '</span><span class="gop-c-name">' + _esc(sugArr[s2].name) + '</span><span class="gop-c-wt">' + _esc(sugArr[s2].wt) + '</span></button>';
    }
    if (!list) list = '<span class="gop-compact-pick-title">Nothing to swap in — create it in the Gear Closet</span>';
    var box = ov.querySelector ? ov.querySelector('[data-gop-swap-options]') : null;
    if (box) box.innerHTML = list;
    _bindSwapOptions(ov);
  }

  function _bindSwapOptions(ov) {
    // Static close/backdrop handlers are bound once in _ensureSwapDialog —
    // this only re-binds the option buttons freshly rendered per open.
    if (!ov || !ov.querySelectorAll) return;
    var opts = ov.querySelectorAll('[data-gop-swap-id]');
    for (var j = 0; j < opts.length; j++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var ctx = _swapAssignCtx;
          var src = _findMappedById(Number(btn.getAttribute('data-gop-swap-id')));
          _closeSwapDialog();
          if (ctx && src) _assignItemToCell(src, ctx.tempKey, ctx.actKey);
        });
      })(opts[j]);
    }
    var sugOpts = ov.querySelectorAll('[data-gop-swap-sug]');
    for (var k = 0; k < sugOpts.length; k++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault(); e.stopPropagation();
          var ctx = _swapAssignCtx;
          var sname = btn.getAttribute('data-gop-swap-sug');
          var sug = null;
          var sugs = SUGGEST[_activeCat] || [];
          for (var i = 0; i < sugs.length; i++) if (sugs[i].name === sname) { sug = sugs[i]; break; }
          _closeSwapDialog();
          if (sug && ctx) {
            // Empty-cell suggestion: create prefilled with the CELL context
            // (band × activity × layer) + the suggestion's name/weight span.
            _openNewItemFlow(_activeCat, ctx.tempKey, ctx.actKey, ctx.layer, _suggestPrefill(sug));
          }
        });
      })(sugOpts[k]);
    }
  }

  function _closeSwapDialog() {
    if (!_mountedSlot || !_mountedSlot.querySelector) return;
    var ov = _mountedSlot.querySelector('.gop-swap-overlay');
    if (ov) ov.setAttribute('hidden', '');
  }

  function _chipPopOpen(chip) {
    var pop = _popEl();
    if (!pop) return;
    var id = chip.getAttribute('data-chip-id');
    var sug = chip.getAttribute('data-chip-sug');
    if (!id && !sug) return;
    _chipPopItem = id ? { id: Number(id) } : { sug: sug };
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
    if (_mountedSlot && _mountedSlot.querySelectorAll) {
      var opens = _mountedSlot.querySelectorAll('.gop-chip-pop-open');
      for (var i = 0; i < opens.length; i++) opens[i].classList.remove('gop-chip-pop-open');
    }
  }

  function _chipPopOnAction(pop, a) {
    if (a === 'close') { _chipPopClose(); return; }
    if (a === 'back') { _chipPopRenderMain(pop); return; }
    if (a === 'remove') {
      var curR = _chipPopFind();
      _chipPopClose();
      if (curR && curR.raw) _deleteItemFromCloset(curR);
      return;
    }
    if (a === 'add') {
      var curA = _chipPopFind();
      if (curA && !curA.raw) _openNewItemFlow(_activeCat, curA.temp[0] || 'gt18', curA.act[0] || 'hiking', curA.layer, _suggestPrefill(curA));
      _chipPopClose();
      return;
    }
    if (a === 'swap') {
      // Swap is gated to the Full Matrix (table) view — the compact view
      // never renders the button, so a stale click can't open the dialog.
      if (_viewMode !== 'table') { _chipPopClose(); return; }
      // Open the Logic Tuner modal in closet-swap mode (user request: the
      // tune gear dialog replaces the old swap dialog; its Save swaps the
      // rated conditions in the CLOSET via __gopTunerSwap).
      var curS = _chipPopFind();
      _chipPopClose();
      if (curS && curS.raw) _openTunerSwap(curS);
      return;
    }
    if (a === 'edit' || a === 'full') {
      // Open the full Gear Item dialog in edit mode (the same modal as
      // Create New Gear Item, prefilled + saving back to the same item).
      // 'full' is the popover's Full Details button — same dialog, matching
      // the Gear Pack's Full Details behavior.
      var curE = _chipPopFind();
      _chipPopClose();
      if (curE && curE.raw) _openEditItemModal(curE.raw);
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
  }

  function _ensureChipPop(slot) {
    if (!slot || typeof document === 'undefined') return;
    var pop = document.createElement('div');
    // gid-pop scopes the SHARED detail-popover styles (GearItemDetail.css())
    // — the same dialog the Gear Pack shows on row hover.
    if (typeof pop.classList.add === 'function') { pop.classList.add('gop-chip-pop'); pop.classList.add('gid-pop'); }
    else pop.className = 'gop-chip-pop gid-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Item options');
    slot.appendChild(pop);
  }

  function _bindEvents(container, props) {
    var openFullBtn = container.querySelector('#gop-open-full');
    if (openFullBtn) {
      openFullBtn.addEventListener('click', function () {
        var wrapper = container.closest ? container.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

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

    // Quick Filters pill (Wildcards / Heavy) — the old Gaps Only filter
    // moved to ⋯ as the Show Gaps toggle.
    var filterPill = container.querySelector('#gop-filter-pill');
    var filterMenu = container.querySelector('#gop-filter-menu');
    var filterBadge = container.querySelector('#gop-filter-badge');
    function syncFilterBadge() {
      var n = Number(!!_activeFilters.wildcards) + Number(!!_activeFilters.heavy);
      if (filterBadge) {
        if (n > 0) { filterBadge.removeAttribute('hidden'); filterBadge.textContent = n; }
        else filterBadge.setAttribute('hidden', '');
      }
    }
    if (filterPill && filterMenu) {
      filterPill.addEventListener('click', function (e) {
        e.stopPropagation();
        var hidden = filterMenu.hasAttribute('hidden');
        if (hidden) filterMenu.removeAttribute('hidden'); else filterMenu.setAttribute('hidden', '');
        filterPill.setAttribute('aria-expanded', hidden ? 'true' : 'false');
      });
      var filterItems = filterMenu.querySelectorAll('[data-filter]');
      for (var fi = 0; fi < filterItems.length; fi++) {
        (function (item) {
          function toggleFilter() {
            var key = item.getAttribute('data-filter');
            _activeFilters[key] = !_activeFilters[key];
            item.classList.toggle('active', _activeFilters[key]);
            item.setAttribute('aria-checked', String(_activeFilters[key]));
            var chk = item.querySelector('.gop-filter-chk');
            if (chk) chk.textContent = _activeFilters[key] ? '☑' : '◻';
            syncFilterBadge();
            _saveState();
            _softRefreshAll();
          }
          item.addEventListener('click', function (e) {
            e.stopPropagation();
            toggleFilter();
          });
          item.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              toggleFilter();
            }
          });
        })(filterItems[fi]);
      }
    }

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
      var simToggleBtn = ovPop.querySelector('#gop-sim-toggle');
      if (simToggleBtn) {
        simToggleBtn.addEventListener('click', function () {
          _simEnabled = !_simEnabled;
          _saveState();
          ovPop.setAttribute('hidden', '');
          ovBtn.setAttribute('aria-expanded', 'false');
          _softRefreshAll();
        });
      }
      var gapsToggleBtn = ovPop.querySelector('#gop-gaps-toggle');
      if (gapsToggleBtn) {
        gapsToggleBtn.addEventListener('click', function () {
          _showGaps = !_showGaps;
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_showGaps
              ? '👁️ Gap indicators shown — coverage bar, gap states and missing-gear labels are visible again.'
              : '👁️ Gap indicators hidden — the optimizer now shows only what you have.');
          }
          _saveState();
          ovPop.setAttribute('hidden', '');
          ovBtn.setAttribute('aria-expanded', 'false');
          _softRefreshAll();
        });
      }
      var reqToggleBtn = ovPop.querySelector('#gop-req-toggle');
      if (reqToggleBtn) {
        reqToggleBtn.addEventListener('click', function () {
          _showRequiredBadges = !_showRequiredBadges;
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast(_showRequiredBadges
              ? '🏷️ Required-slot badges shown — ✓ green marks equipped essential layers, ⚠️ amber marks the layers needed for a complete set.'
              : '🏷️ Required-slot badges hidden — cells no longer mark the essential layers.');
          }
          _saveState();
          ovPop.setAttribute('hidden', '');
          ovBtn.setAttribute('aria-expanded', 'false');
          _softRefreshAll();
        });
      }
    }

    var noteDismissBtn = container.querySelector('#gop-note-dismiss');
    if (noteDismissBtn) {
      noteDismissBtn.addEventListener('click', function () {
        _modeNoteDismissed = true;
        _saveState();
        _softRefreshAll();
      });
    }

    var closeSimBtn = container.querySelector('#btn-close-sim-drawer');
    if (closeSimBtn) {
      closeSimBtn.addEventListener('click', function () {
        _simEnabled = false;
        _saveState();
        _softRefreshAll();
      });
    }

    function wireSimPill(pillId, pickerId) {
      var pill = container.querySelector(pillId);
      var picker = container.querySelector(pickerId);
      if (pill && picker) {
        pill.addEventListener('click', function (e) {
          e.stopPropagation();
          var isOpen = picker.classList.contains('open');
          var allPicks = container.querySelectorAll('.sim-popover-picker');
          for (var p = 0; p < allPicks.length; p++) allPicks[p].classList.remove('open');
          if (!isOpen) picker.classList.add('open');
        });
      }
    }
    wireSimPill('#pill-temp', '#picker-temp');
    wireSimPill('#pill-weather', '#picker-weather');
    wireSimPill('#pill-style', '#picker-style');
    wireSimPill('#pill-act', '#picker-act');

    var tempSlider = container.querySelector('#sim-temp-slider');
    if (tempSlider) {
      var simSliderTimer = null;
      tempSlider.addEventListener('input', function () {
        _simTemp = Number(tempSlider.value);
        var simDesc = _simTemp <= 0 ? 'Freezing' : _simTemp <= 8 ? 'Chilly' : _simTemp <= 15 ? 'Mild' : 'Warm';
        var disp = container.querySelector('#picker-temp-display');
        if (disp) disp.textContent = _simTemp + '°C (' + simDesc + ')';
        var pval = container.querySelector('#pill-temp-val');
        if (pval) pval.textContent = _simTemp + '°C (' + simDesc + ')';
        _saveState();
        // Dragging fires per tick — only the final value matters. Update the
        // labels instantly, defer the expensive re-render until the drag stops.
        clearTimeout(simSliderTimer);
        simSliderTimer = setTimeout(function () { _softRefreshAll(); }, 120);
      });
    }

    var presets = container.querySelectorAll('[data-preset-temp]');
    for (var ps = 0; ps < presets.length; ps++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _simTemp = Number(btn.getAttribute('data-preset-temp'));
          _saveState();
          _softRefreshAll();
        });
      })(presets[ps]);
    }

    var wopts = container.querySelectorAll('[data-weather-opt]');
    for (var wo = 0; wo < wopts.length; wo++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _simWeather = btn.getAttribute('data-weather-opt');
          _saveState();
          _softRefreshAll();
        });
      })(wopts[wo]);
    }

    var sopts = container.querySelectorAll('[data-style-opt]');
    for (var so = 0; so < sopts.length; so++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _simTripStyle = btn.getAttribute('data-style-opt');
          _saveState();
          _softRefreshAll();
        });
      })(sopts[so]);
    }

    var aopts = container.querySelectorAll('[data-act-opt]');
    for (var ao = 0; ao < aopts.length; ao++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          _activeAct = btn.getAttribute('data-act-opt');
          _saveState();
          _softRefreshAll();
        });
      })(aopts[ao]);
    }

    var autoOptBtn = container.querySelector('#btn-auto-optimize');
    if (autoOptBtn) {
      autoOptBtn.addEventListener('click', function () {
        var sugs = SUGGEST['Clothing'] || [];
        var targetAct = _activeAct === 'all' ? 'hiking' : _activeAct;
        // Plan against the LIVE simulator temperature (matches the mockup's
        // getAutoOptimizePlan) — the old code used the last anatomy band.
        var matchedTemp = _tempByKey(_bandForTemp(_simTemp)) || TEMPS[3];
        var found = null;
        for (var s = 0; s < sugs.length; s++) {
          var sg = sugs[s];
          if (_matchesSug(sg, matchedTemp.key, targetAct)) {
            var exists = CATS['Clothing'].items.some(function (it) { return it.name === sg.name; });
            if (exists) continue;
            // Skip suggestions whose layer is already filled at this band —
            // mirrors the mockup's plan logic (don't add a base layer when
            // the user already owns one that fits).
            var layerFilled = CATS['Clothing'].items.some(function (it) {
              return it.layer === sg.layer && _matches(it, matchedTemp.key, targetAct);
            });
            if (layerFilled) continue;
            found = sg;
            break;
          }
        }
        var deltaBox = container.querySelector('#auto-opt-delta-box');
        if (found && deltaBox) {
          deltaBox.removeAttribute('hidden');
          var deltaVal = container.querySelector('#auto-opt-delta-val');
          if (deltaVal) deltaVal.textContent = 'Add ' + found.name + ' (' + found.wt + ') for ' + matchedTemp.label;
        }
        if (found) {
          // Pass the suggestion itself so the create dialog prefills the
          // name + typical weight too, not just category/subcategory/band.
          _openNewItemFlow('Clothing', matchedTemp.key, targetAct, found.layer, {
            name: found.name,
            weight: found.wt,
            bestForTemp: found.temp.join(';'),
            bestForActivity: found.act.join(';')
          });
          if (typeof window.globalShowToast === 'function') {
            window.globalShowToast('⚡ Auto-optimized layering kit for ' + _simTemp + '°C ' + _simWeather + '!');
          }
        } else if (typeof window.globalShowToast === 'function') {
          window.globalShowToast('✅ Layering kit already dialed for ' + _simTemp + '°C ' + _simWeather + '!');
        }
      });
    }

    var openAnatomyBtn = container.querySelector('#btn-open-sim-anatomy');
    var anatomyModal = container.querySelector('#anatomy-modal');

    function openAnatomy(tempK, actK) {
      if (tempK) _anatomyTemp = tempK;
      if (actK) _anatomyAct = actK;
      // Render the card for the requested band/activity BEFORE showing it
      // (the modal is built with the default band at panel render) — an
      // in-place card swap keeps the overlay mounted, so no flicker.
      _refreshAnatomyModal();
      if (anatomyModal) anatomyModal.removeAttribute('hidden');
    }
    if (openAnatomyBtn) {
      // From the simulator drawer, preview the LIVE sim band + activity.
      openAnatomyBtn.addEventListener('click', function () {
        openAnatomy(_bandForTemp(_simTemp), _activeAct === 'all' ? 'hiking' : _activeAct);
      });
    }

    var rowPrevs = container.querySelectorAll('[data-open-anatomy-temp]');
    for (var rp = 0; rp < rowPrevs.length; rp++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          openAnatomy(btn.getAttribute('data-open-anatomy-temp'), btn.getAttribute('data-open-anatomy-act'));
        });
      })(rowPrevs[rp]);
    }

    // Row Sort lives on the matrix HEADERS (Full Matrix only): the
    // Temperature header toggles coldest-first ⇄ warmest-first, the Activity
    // header cycles canonical order → A–Z → Z–A. The ⋯ overflow's Row Sort
    // section is gone — the header buttons ARE the control (user request).
    var thSortTemps = container.querySelectorAll('[data-sort-temp="1"]');
    for (var tst = 0; tst < thSortTemps.length; tst++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _sortTempDir = _sortTempDir === 'asc' ? 'desc' : 'asc';
          _saveState();
          _softRefreshAll();
        });
      })(thSortTemps[tst]);
    }
    var thSortActs = container.querySelectorAll('[data-sort-act="1"]');
    for (var tsa = 0; tsa < thSortActs.length; tsa++) {
      (function (btn) {
        btn.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          _sortActDir = _sortActDir === 'order' ? 'asc' : (_sortActDir === 'asc' ? 'desc' : 'order');
          _saveState();
          _softRefreshAll();
        });
      })(thSortActs[tsa]);
    }

    // Anatomy modal internal controls (close / done / band chips). Shared by
    // the initial render and _refreshAnatomyModal — band switching re-creates
    // the card, so its buttons must be re-bound there (user report: switching
    // bands rebuilt the whole panel and the dialog flickered).
    if (anatomyModal) _bindAnatomyModal(anatomyModal);

    var openPackBtn = container.querySelector('#btn-open-sim-pack');
    var packModal = container.querySelector('#pack-summary-modal');
    var closePackBtn = container.querySelector('#btn-close-pack-summary');
    var donePackBtn = container.querySelector('#btn-done-pack-summary');
    var printPackBtn = container.querySelector('#btn-print-pack-summary');
    var copyChecklistBtn = container.querySelector('#btn-copy-checklist');

    if (openPackBtn && packModal) {
      openPackBtn.addEventListener('click', function () { packModal.removeAttribute('hidden'); });
    }
    if (closePackBtn && packModal) {
      closePackBtn.addEventListener('click', function () { packModal.setAttribute('hidden', ''); });
    }
    if (donePackBtn && packModal) {
      donePackBtn.addEventListener('click', function () { packModal.setAttribute('hidden', ''); });
    }
    if (printPackBtn) {
      printPackBtn.addEventListener('click', function () { window.print(); });
    }
    if (copyChecklistBtn) {
      copyChecklistBtn.addEventListener('click', function () {
        var lines = ['--- UL TRIP PLANNER PACK LIST ---'];
        lines.push('Conditions: ' + _simTemp + '°C · ' + _simWeather + ' · ' + _simTripStyle);
        for (var k = 0; k < TAXONOMY.ORDER.length; k++) {
          var cKey = TAXONOMY.ORDER[k];
          var cat = CATS[cKey];
          if (cat.items.length) {
            lines.push('\n[' + cKey.toUpperCase() + ']');
            for (var i = 0; i < cat.items.length; i++) {
              lines.push('[ ] ' + cat.items[i].name + ' (' + cat.items[i].wt + ')');
            }
          }
        }
        var text = lines.join('\n');
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text);
          if (typeof window.globalShowToast === 'function') window.globalShowToast('📋 Checklist copied to clipboard!');
        } else {
          if (typeof window.globalShowToast === 'function') window.globalShowToast('Checklist copied!');
        }
      });
    }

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
          // The + button opens the CREATE-ITEM dialog prefilled with the
          // cell's context — category, temperature band, activity and layer
          // subcategory (user request: "+ assign gear from closet should open
          // the create item dialog"). The user types a name and saves.
          var ctx = _matrixCtx[Number(btn.getAttribute('data-m-add'))];
          _openNewItemFlow(_activeCat, ctx.tempKey, ctx.actKey, ctx.layer);
        });
      })(addBtns[ai]);
    }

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

  function _wireDocListeners() {
    if (_docWired || typeof document === 'undefined') return;
    _docWired = true;
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        _chipPopClose();
        _closeSwapDialog();
        var slot = window.__gopSlotEl;
        if (slot && slot.querySelector) {
          var op = slot.querySelector('#gop-overflow-popover');
          var ob = slot.querySelector('#gop-overflow-btn');
          if (op) op.setAttribute('hidden', '');
          if (ob) ob.setAttribute('aria-expanded', 'false');
          var anatomyM = slot.querySelector('#anatomy-modal');
          if (anatomyM) anatomyM.setAttribute('hidden', '');
          var packM = slot.querySelector('#pack-summary-modal');
          if (packM) packM.setAttribute('hidden', '');
          var pickers = slot.querySelectorAll('.sim-popover-picker');
          for (var p = 0; p < pickers.length; p++) pickers[p].classList.remove('open');
          var fmEsc = slot.querySelector('#gop-filter-menu');
          if (fmEsc) fmEsc.setAttribute('hidden', '');
          var fpbEsc = slot.querySelector('#gop-filter-pill');
          if (fpbEsc) fpbEsc.setAttribute('aria-expanded', 'false');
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
      var fm = slot.querySelector('#gop-filter-menu');
      var fw = slot.querySelector('#gop-filter-wrap');
      var fpb = slot.querySelector('#gop-filter-pill');
      if (fm && !fm.hasAttribute('hidden') && fw && ev && ev.target &&
          typeof ev.target.closest === 'function' && typeof fw.contains === 'function') {
        if (!fw.contains(ev.target)) {
          fm.setAttribute('hidden', '');
          if (fpb) fpb.setAttribute('aria-expanded', 'false');
        }
      }
      var pickers = slot.querySelectorAll('.sim-popover-picker.open');
      for (var pi = 0; pi < pickers.length; pi++) {
        var pickerEl = pickers[pi];
        var parentPill = pickerEl.parentElement;
        if (parentPill && typeof parentPill.contains === 'function' && ev && ev.target) {
          if (!parentPill.contains(ev.target)) {
            pickerEl.classList.remove('open');
          }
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
    slot.innerHTML = _buildHtml(window.__gopProps || {});
    _ensureChipPop(slot);
    _ensureSwapDialog(slot);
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
    _ensureSwapDialog(slotEl);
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

