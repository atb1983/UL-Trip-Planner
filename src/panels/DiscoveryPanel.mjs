/**
 * DiscoveryPanel — full-screen destination explorer with big visual grid.
 * =========================================================================
 *
 * Renders a rich discovery feed into the inspector slot. Mirrors the
 * WidgetsPanel pattern: big grid cards, search, category/radius filters,
 * sort options, preview sidebar on hover/click, localStorage persistence,
 * and soft-refresh (DOM-only mutations for filter/sort changes).
 *
 * Business logic preserved from the original DiscoveryPanel (PR-P.3):
 *   - Reads places from window.FavoritePlacesRepository.getAll()
 *   - Falls back to localStorage.td_favourite_places
 *   - Computes haversine distances from home base
 *   - Clicking a card → globalSelectLocation(name, lat, lon)
 *   - Uses _thumbForPlace() for category emoji detection
 *
 * Mount contract (InspectorSlot pattern):
 *   window.DiscoveryPanel = { mount(slotEl, props), unmount(), refresh() }
 *
 * Conventions:
 *   - NO `import` statements (GAS include-pipeline gotcha)
 *   - Window-attached; IIFE for scope isolation
 *   - Glass theme tokens (var(--glass), var(--border-mockup), etc.)
 *   - Outfit headings, Inter body text
 */

(function () {
  'use strict';

  // ── Constants ──────────────────────────────────────────────────────────
  var PANEL_ID = 'dp-discovery';
  var VIS_KEY = 'td_discovery_view';
  var CAT_KEY = 'td_discovery_category';
  var SORT_KEY = 'td_discovery_sort';
  var RADIUS_KEY = 'td_discovery_radius';
  var COLLAPSE_KEY = 'td_discovery_collapsed';

  // Category → hero color gradient mapping.
  var CAT_HERO = {
    'Peak':      'linear-gradient(135deg, rgba(139,92,246,0.25) 0%, rgba(59,130,246,0.10) 100%)',
    'Mountain':  'linear-gradient(135deg, rgba(139,92,246,0.25) 0%, rgba(59,130,246,0.10) 100%)',
    'Lake':      'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(16,185,129,0.10) 100%)',
    'Water':     'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(59,130,246,0.10) 100%)',
    'Camp':      'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
    'Trail':     'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(251,191,36,0.10) 100%)',
    'Forest':    'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
    'Desert':    'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(239,68,68,0.10) 100%)',
    'Beach':     'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(99,102,241,0.10) 100%)',
    'Viewpoint': 'linear-gradient(135deg, rgba(99,102,241,0.25) 0%, rgba(139,92,246,0.10) 100%)',
    'Other':     'linear-gradient(135deg, rgba(100,116,139,0.25) 0%, rgba(148,163,184,0.10) 100%)'
  };

  var CAT_ACCENT = {
    'Peak':      'rgba(139,92,246,1)',
    'Mountain':  'rgba(139,92,246,1)',
    'Lake':      'rgba(6,182,212,1)',
    'Water':     'rgba(6,182,212,1)',
    'Camp':      'rgba(16,185,129,1)',
    'Trail':     'rgba(245,158,11,1)',
    'Forest':    'rgba(16,185,129,1)',
    'Desert':    'rgba(245,158,11,1)',
    'Beach':     'rgba(6,182,212,1)',
    'Viewpoint': 'rgba(99,102,241,1)',
    'Other':     'rgba(100,116,139,1)'
  };

  var RADIUS_OPTS = [
    { val: 0, label: 'All' },
    { val: 5, label: '5 km' },
    { val: 10, label: '10 km' },
    { val: 30, label: '30 km' },
    { val: 50, label: '50 km' }
  ];

  // ── State ───────────────────────────────────────────────────────────────
  var _view = 'grid';
  var _activeCat = 'all';
  var _sortField = 'distance';
  var _sortDir = 'asc';
  var _radius = 0;
  var _searchFilter = '';
  var _collapsedGroups = {};
  var _pinnedWidget = null;
  var _previewTimer = null;
  var _searchTimer = null;
  var _places = [];
  var _home = { name: '', lat: null, lon: null };


  // ── Persistence helpers ─────────────────────────────────────────────────
  function _loadState() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var v = window.localStorage.getItem(VIS_KEY);
      if (v === 'list' || v === 'grid') _view = v;
      var c = window.localStorage.getItem(CAT_KEY);
      if (c) _activeCat = c;
      var s = window.localStorage.getItem(SORT_KEY);
      if (s) { try { var so = JSON.parse(s); if (so.field) _sortField = so.field; if (so.dir) _sortDir = so.dir; } catch (_) {} }
      var r = window.localStorage.getItem(RADIUS_KEY);
      if (r != null) _radius = Number(r) || 0;
      var col = window.localStorage.getItem(COLLAPSE_KEY);
      if (col) { try { _collapsedGroups = JSON.parse(col) || {}; } catch (_) {} }
    } catch (_) {}
  }
  function _saveViewState() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(VIS_KEY, _view);
      window.localStorage.setItem(CAT_KEY, _activeCat);
      window.localStorage.setItem(SORT_KEY, JSON.stringify({ field: _sortField, dir: _sortDir }));
      window.localStorage.setItem(RADIUS_KEY, String(_radius));
    } catch (_) {}
  }
  function _saveCollapse() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify(_collapsedGroups));
    } catch (_) {}
  }

  _loadState();

  // ── Escape helpers ──────────────────────────────────────────────────────
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  }

  // ── i18n helper — reads from window.i18nDict using current locale ───────
  function _t(key) {
    try {
      if (typeof window === 'undefined' || !window.i18nDict) return key;
      var entry = window.i18nDict[key];
      if (!entry || typeof entry !== 'object') return key;
      var locale = (window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
      return entry[locale] || entry.en || key;
    } catch (_) { return key; }
  }
  function _applyI18n(container) {
    if (!container || typeof window === 'undefined') return;
    try {
      if (window.globalReapplyI18n && typeof window.globalReapplyI18n === 'function') {
        window.globalReapplyI18n();
      }
    } catch (_) {}
  }

  // ── Data layer (preserved from original DiscoveryPanel) ─────────────────
  function _readHome() {
    var out = { name: '', lat: null, lon: null };
    if (typeof window === 'undefined' || !window.localStorage) return out;
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      if (coordRaw) { var c = JSON.parse(coordRaw); if (c && typeof c.lat === 'number' && typeof c.lon === 'number') { out.lat = c.lat; out.lon = c.lon; } }
    } catch (_) {}
    try {
      var nameRaw = window.localStorage.getItem('user_location_name');
      if (nameRaw) out.name = String(nameRaw);
    } catch (_) {}
    return out;
  }

  function _readPlaces() {
    var places = [];
    if (typeof window === 'undefined') return places;
    try { var repo = window.FavoritePlacesRepository; if (repo && typeof repo.getAll === 'function') { var all = repo.getAll(); if (Array.isArray(all)) places = all; } } catch (_) {}
    if (places.length) return places;
    try { if (window.localStorage) { var raw = window.localStorage.getItem('td_favourite_places'); if (raw) { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) places = parsed; } } } catch (_) {}
    return places;
  }

  function _haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function _thumbForPlace(p) {
    if (!p || typeof p !== 'object') return '📍';
    if (p.icon) return String(p.icon).slice(0, 2);
    if (Array.isArray(p.tags) && p.tags.length) {
      var t = ' ' + String(p.tags[0]).toLowerCase() + ' ';
      if (t.indexOf(' mountain ') >= 0 || t.indexOf(' peak ') >= 0 || t.indexOf(' alpine ') >= 0) return '🏔️';
      if (t.indexOf(' lake ') >= 0 || t.indexOf(' water ') >= 0 || t.indexOf(' river ') >= 0) return '🏞️';
      if (t.indexOf(' forest ') >= 0 || t.indexOf(' trail ') >= 0 || t.indexOf(' woodland ') >= 0) return '🌲';
      if (t.indexOf(' beach ') >= 0 || t.indexOf(' coast ') >= 0 || t.indexOf(' ocean ') >= 0) return '🏖️';
      if (t.indexOf(' desert ') >= 0 || t.indexOf(' arid ') >= 0) return '🏜️';
      if (t.indexOf(' park ') >= 0 || t.indexOf(' camping ') >= 0) return '🏕️';
      if (t.indexOf(' city ') >= 0 || t.indexOf(' urban ') >= 0) return '🏙️';
      return '🏷️';
    }
    return '📍';
  }

  function _catForPlace(p) {
    if (!p || typeof p !== 'object') return 'Other';
    if (p.category) return p.category;
    var thumb = _thumbForPlace(p);
    if (thumb === '🏔️') return 'Peak';
    if (thumb === '🏞️' || thumb === '💧') return 'Lake';
    if (thumb === '🌲') return 'Trail';
    if (thumb === '🏖️') return 'Beach';
    if (thumb === '🏜️') return 'Desert';
    if (thumb === '🏕️') return 'Camp';
    return 'Other';
  }

  function _heroForCat(cat) {
    return CAT_HERO[cat] || CAT_HERO['Other'];
  }

  function _accentForCat(cat) {
    return CAT_ACCENT[cat] || CAT_ACCENT['Other'];
  }

  // ── Data processing ─────────────────────────────────────────────────────
  function _buildPlaceList() {
    _places = _readPlaces();
    _home = _readHome();

    var withDist = _places.map(function (p, i) {
      var d = null;
      if (_home.lat != null && _home.lon != null && p && typeof p.lat === 'number' && typeof p.lon === 'number') {
        d = _haversineKm(_home.lat, _home.lon, p.lat, p.lon);
      }
      return { place: p, index: i, dist: d, cat: _catForPlace(p) };
    });

    return withDist;
  }

  function _filterAndSort(list) {
    var filtered = list.slice();

    // Category filter
    if (_activeCat !== 'all') {
      filtered = filtered.filter(function (x) { return x.cat === _activeCat; });
    }

    // Radius filter
    if (_radius > 0) {
      filtered = filtered.filter(function (x) { return x.dist != null && x.dist <= _radius; });
    }

    // Search filter
    if (_searchFilter) {
      var q = _searchFilter.toLowerCase();
      filtered = filtered.filter(function (x) {
        var p = x.place;
        var name = (p && (p.name || p.locationName || p.city)) || '';
        var region = (p && p.region) || '';
        var country = (p && p.country) || '';
        var tags = (p && Array.isArray(p.tags)) ? p.tags.join(' ') : '';
        return (name.toLowerCase().indexOf(q) >= 0 || region.toLowerCase().indexOf(q) >= 0 || country.toLowerCase().indexOf(q) >= 0 || tags.toLowerCase().indexOf(q) >= 0);
      });
    }

    // Sort
    if (_sortField === 'name') {
      filtered.sort(function (a, b) {
        var na = ((a.place && (a.place.name || a.place.locationName || a.place.city)) || '').toLowerCase();
        var nb = ((b.place && (b.place.name || b.place.locationName || b.place.city)) || '').toLowerCase();
        return _sortDir === 'asc' ? na.localeCompare(nb) : nb.localeCompare(na);
      });
    } else {
      // distance sort (default)
      filtered.sort(function (a, b) {
        if (a.dist == null && b.dist == null) return 0;
        if (a.dist == null) return 1;
        if (b.dist == null) return -1;
        return _sortDir === 'asc' ? a.dist - b.dist : b.dist - a.dist;
      });
    }

    return filtered;
  }

  // ── Condensed list ──────────────────────────────────────────────────────
  function _buildCondensedCard(x, idx) {
    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '';
    var thumb = _thumbForPlace(p);
    var cat = x.cat;
    var accent = _accentForCat(cat);
    var distStr = _distLabel(x.dist);
    var lat = (p && typeof p.lat === 'number') ? p.lat : null;
    var lon = (p && typeof p.lon === 'number') ? p.lon : null;
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('disc-' + idx);

    var dataAttrs = 'data-dp-card="' + _esc(cardId) + '"'
      + ' data-name="' + _escAttr(name) + '"'
      + ' data-cat="' + _escAttr(cat) + '"'
      + ' data-index="' + idx + '"';
    if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
    if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

    var html = '<div class="dp-condensed-card" ' + dataAttrs + ' role="button" tabindex="0" aria-label="' + _escAttr(name) + '">'
      + '<span class="dp-cc-thumb" style="background:' + _heroForCat(cat) + '">' + _esc(thumb) + '</span>'
      + '<div class="dp-cc-body">'
      + '<div class="dp-cc-name">' + _esc(name) + '</div>'
      + (region ? '<div class="dp-cc-meta">' + _esc(region) + '</div>' : '')
      + '</div>'
      + '<span class="dp-cc-cat" style="color:' + accent + '">' + _esc(cat) + '</span>'
      + (distStr ? '<span class="dp-cc-dist">' + distStr + ' km</span>' : '<span class="dp-cc-dist dp-cc-dist-na">--</span>')
      + '</div>';
    return html;
  }

  function _buildCondensedView(raw, list) {
    var total = _places.length;
    var homeName = _home.name || 'Your area';
    var nearbyCount = 0;
    for (var di = 0; di < raw.length; di++) { if (raw[di].dist != null && raw[di].dist <= 30) nearbyCount++; }
    var heroMeta = nearbyCount > 0
      ? (nearbyCount + ' ' + _t('discovery.spot' + (nearbyCount === 1 ? '' : 's')) + ' ' + _t('discovery.within30km'))
      : (total + ' ' + _t('discovery.savedLocation' + (total === 1 ? '' : 's')));

    var show = list.slice(0, 4);

    var html = '<div class="dp-condensed-head">'
      + '<div class="dp-condensed-title"><span class="dp-condensed-ico">🧭</span> <span data-i18n="discovery.condensed.title">Discovery</span></div>'
      + '<div class="dp-condensed-sub"><span class="dp-hs-pin">📍</span> ' + _esc(homeName) + ' · ' + _esc(heroMeta) + '</div>'
      + '</div>';

    html += '<div class="dp-condensed-list">';
    if (show.length === 0) {
      html += '<div class="dp-condensed-empty"><span class="dp-condensed-empty-ico">🧭</span>'
        + '<div class="dp-condensed-empty-text" data-i18n="discovery.condensed.empty">No saved destinations</div></div>';
    } else {
      for (var i = 0; i < show.length; i++) html += _buildCondensedCard(show[i], i);
    }
    html += '</div>';

    html += '<div class="dp-condensed-foot">'
      + '<button type="button" class="dp-see-all-btn" data-dp-see-all>'
      + '<span class="dp-see-all-inner">'
      + '<span class="dp-see-all-label"><span data-i18n="discovery.condensed.seeAll">See All</span> ' + total + ' <span data-i18n="' + (total === 1 ? 'discovery.footer.destination' : 'discovery.footer.destinations') + '">destination' + (total === 1 ? '' : 's') + '</span></span>'
      + '<span class="dp-see-all-hint" data-i18n="discovery.condensed.seeAllHint">Tap to explore full map &amp; filters</span>'
      + '</span>'
      + '<span class="dp-see-all-arrow">→</span>'
      + '</button>'
      + '</div>';

    return html;
  }

  // ── Hero banner (full-screen mode) ──────────────────────────────────────
  function _buildHeroBanner(raw) {
    var homeName = _home.name || 'Your area';
    var total = _places.length;
    var nearbyCount = 0;
    for (var di = 0; di < raw.length; di++) { if (raw[di].dist != null && raw[di].dist <= 30) nearbyCount++; }
    var spotsLabel = nearbyCount > 0
      ? (nearbyCount + ' ' + _t('discovery.spot' + (nearbyCount === 1 ? '' : 's')) + ' ' + _t('discovery.nearby'))
      : (total + ' ' + _t('discovery.savedLocation' + (total === 1 ? '' : 's')));

    return '<div class="dp-hero-banner">'
      + '<div class="dp-hero-bg"></div>'
      + '<button type="button" class="dp-hero-back" data-dp-collapse title="' + _escAttr(_t('discovery.back')) + '" aria-label="' + _escAttr(_t('discovery.back.aria')) + '">‹</button>'
      + '<div class="dp-hero-content">'
      + '<div class="dp-hero-compass">🧭</div>'
      + '<h2 class="dp-hero-heading" data-i18n="discovery.hero.heading">Discover</h2>'
      + '<p class="dp-hero-subtitle" data-i18n="discovery.hero.subtitle">Find amazing outdoor spots near your home base</p>'
      + '<div class="dp-hero-location">'
      + '<span class="dp-hero-loc-pin">📍</span>'
      + '<span class="dp-hero-loc-name">' + _esc(homeName) + '</span>'
      + '<span class="dp-hero-loc-spots">· ' + _esc(spotsLabel) + '</span>'
      + '</div>'
      + '<button type="button" class="dp-hero-cta" data-dp-discover aria-label="' + _escAttr(_t('discovery.hero.ctaLabel') + ' ' + homeName) + '">'
      + '<span class="dp-hero-cta-ico">🔍</span>'
      + '<span class="dp-hero-cta-text">'
      + '<span class="dp-hero-cta-label">' + _t('discovery.hero.ctaLabel') + ' <span class="dp-hero-loc-name-inline">' + _esc(homeName) + '</span></span>'
      + '<span class="dp-hero-cta-hint" data-i18n="discovery.hero.ctaHint">Search the surrounding area for hidden gems</span>'
      + '</span>'
      + '<span class="dp-hero-cta-arrow">→</span>'
      + '</button>'
      + '</div>'
      + '</div>';
  }

  // ── Build helpers ────────────────────────────────────────────────────────
  function _distLabel(dist) {
    if (dist == null || !isFinite(dist)) return null;
    return dist < 10 ? dist.toFixed(1) : String(Math.round(dist));
  }

  function _buildCategoryChips(list) {
    var cats = {};
    for (var i = 0; i < list.length; i++) {
      var c = list[i].cat;
      cats[c] = (cats[c] || 0) + 1;
    }
    var keys = Object.keys(cats).sort();
    var html = '<span class="dp-chip' + (_activeCat === 'all' ? ' on' : '') + '" data-dp-cat="all" role="button" tabindex="0">All</span>';
    for (var k = 0; k < keys.length; k++) {
      var cat = keys[k];
      html += '<span class="dp-chip' + (_activeCat === cat ? ' on' : '') + '" data-dp-cat="' + _escAttr(cat) + '" role="button" tabindex="0">' + _esc(cat) + ' <em>' + cats[cat] + '</em></span>';
    }
    return html;
  }

  function _buildRadiusChips() {
    var homeSet = _home.lat != null && _home.lon != null;
    var html = '';
    for (var i = 0; i < RADIUS_OPTS.length; i++) {
      var o = RADIUS_OPTS[i];
      var cls = 'dp-chip dp-radius-chip' + (_radius === o.val ? ' on' : '') + (!homeSet ? ' dp-radius-disabled' : '');
      html += '<span class="' + cls + '" data-dp-radius="' + o.val + '" role="button" tabindex="' + (homeSet ? '0' : '-1') + '" title="' + (!homeSet ? _t('discovery.radius.needHome') : '') + '">' + o.label + '</span>';
    }
    return html;
  }

  function _buildGridCard(x, idx) {
    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '';
    var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var thumb = _thumbForPlace(p);
    var cat = x.cat;
    var hero = _heroForCat(cat);
    var accent = _accentForCat(cat);
    var tags = (p && Array.isArray(p.tags)) ? p.tags.slice(0, 3) : [];
    var dist = x.dist;
    var distStr = _distLabel(dist);
    var lat = (p && typeof p.lat === 'number') ? p.lat : null;
    var lon = (p && typeof p.lon === 'number') ? p.lon : null;
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('disc-' + idx);

    var dataAttrs = 'data-dp-card="' + _esc(cardId) + '"'
      + ' data-name="' + _escAttr(name) + '"'
      + ' data-cat="' + _escAttr(cat) + '"'
      + ' data-index="' + idx + '"';
    if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
    if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

    var html = '<div class="dp-card" ' + dataAttrs + ' role="button" tabindex="0" aria-label="' + _escAttr(name) + '">'
      + '<div class="dp-card-hero" style="background:' + hero + '">'
      + '<span class="dp-card-cat-badge" style="background:' + accent + '">' + _esc(cat) + '</span>'
      + '<span class="dp-card-emoji">' + _esc(thumb) + '</span>'
      + '</div>'
      + '<div class="dp-card-body">'
      + '<div class="dp-card-name">' + _esc(name) + '</div>';
    if (loc) html += '<div class="dp-card-loc">📍 ' + _esc(loc) + '</div>';
    else if (lat != null && lon != null) html += '<div class="dp-card-loc">📍 ' + lat.toFixed(3) + '°, ' + lon.toFixed(3) + '°</div>';
    if (distStr) html += '<div class="dp-card-dist"><span class="dp-dist-num">' + distStr + '</span><span class="dp-dist-unit">km</span></div>';
    if (tags.length) {
      html += '<div class="dp-card-tags">';
      for (var j = 0; j < tags.length; j++) html += '<span class="dp-tag">' + _esc(String(tags[j])) + '</span>';
      html += '</div>';
    }
    html += '</div></div>';
    return html;
  }

  function _buildListRow(x, idx) {
    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '';
    var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var thumb = _thumbForPlace(p);
    var cat = x.cat;
    var accent = _accentForCat(cat);
    var distStr = _distLabel(x.dist);
    var lat = (p && typeof p.lat === 'number') ? p.lat : null;
    var lon = (p && typeof p.lon === 'number') ? p.lon : null;
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('disc-' + idx);

    var dataAttrs = 'data-dp-card="' + _esc(cardId) + '"'
      + ' data-name="' + _escAttr(name) + '"'
      + ' data-cat="' + _escAttr(cat) + '"'
      + ' data-index="' + idx + '"';
    if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
    if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

    var html = '<div class="dp-row" ' + dataAttrs + ' role="button" tabindex="0" aria-label="' + _escAttr(name) + '">'
      + '<span class="dp-row-emoji" style="background:' + _heroForCat(cat) + '">' + _esc(thumb) + '</span>'
      + '<span class="dp-row-info">'
      + '<span class="dp-row-name">' + _esc(name) + '</span>'
      + (loc ? '<span class="dp-row-loc">' + _esc(loc) + '</span>' : '')
      + '</span>'
      + '<span class="dp-row-cat" style="color:' + accent + '">' + _esc(cat) + '</span>'
      + (distStr ? '<span class="dp-row-dist">' + distStr + ' km</span>' : '')
      + '</div>';
    return html;
  }

  function _buildEmptyState() {
    var homeSet = _home.lat != null && _home.lon != null;
    if (!homeSet) {
      return '<div class="dp-empty">'
        + '<div class="dp-empty-hero">'
        + '<span class="dp-empty-ico">📍</span>'
        + '</div>'
        + '<div class="dp-empty-title" data-i18n="discovery.noHome.title">Set your home location</div>'
        + '<div class="dp-empty-sub" data-i18n="discovery.noHome.sub">Set a home base to discover outdoor spots nearby and see distance filters.</div>'
        + '<button type="button" class="dp-empty-cta" data-dp-open-map>📍 ' + _t('discovery.noHome.cta') + '</button>'
        + '</div>';
    }
    return '<div class="dp-empty">'
      + '<div class="dp-empty-hero">'
      + '<span class="dp-empty-ico">🧭</span>'
      + '</div>'
      + '<div class="dp-empty-title" data-i18n="discovery.empty.title">No saved destinations</div>'
      + '<div class="dp-empty-sub" data-i18n="discovery.empty.sub">Explore the map or trip planner to save your first adventure spot.</div>'
      + '<button type="button" class="dp-empty-cta" data-dp-open-map>🗺️ ' + _t('discovery.empty.cta') + '</button>'
      + '</div>';
  }

  function _buildNoMatchState() {
    return '<div class="dp-empty">'
      + '<div class="dp-empty-hero dp-empty-hero-sm">'
      + '<span class="dp-empty-ico">🔍</span>'
      + '</div>'
      + '<div class="dp-empty-title" data-i18n="discovery.noMatch.title">No destinations match</div>'
      + '<div class="dp-empty-sub" data-i18n="discovery.noMatch.sub">Try adjusting your filters or search term.</div>'
      + '<button type="button" class="dp-empty-cta dp-empty-cta-sm" data-dp-clear-filters>' + _t('discovery.noMatch.clear') + '</button>'
      + '</div>';
  }

  // ── Preview sidebar ─────────────────────────────────────────────────────
  function _buildPreviewSidebar() {
    return '<div class="dp-preview" id="dp-preview">'
      + '<div class="dp-preview-placeholder" id="dp-preview-placeholder">'
      + '<span class="dp-pv-empty-ico">👆</span>'
      + '<span class="dp-pv-empty-text" data-i18n="discovery.preview.placeholder">Hover or click a destination to preview it here</span>'
      + '</div>'
      + '<div class="dp-preview-content hidden" id="dp-preview-content">'
      + '<div class="dp-pv-hero" id="dp-pv-hero"></div>'
      + '<div class="dp-pv-name" id="dp-pv-name"></div>'
      + '<div class="dp-pv-loc" id="dp-pv-loc"></div>'
      + '<div class="dp-pv-dist-wrap"><span class="dp-pv-dist" id="dp-pv-dist"></span><span class="dp-pv-dist-from" data-i18n="discovery.preview.fromHome"> from home</span></div>'
      + '<div class="dp-pv-tags" id="dp-pv-tags"></div>'
      + '<div class="dp-pv-actions" id="dp-pv-actions">'
      + '<button type="button" class="dp-pv-btn dp-pv-btn-primary" id="dp-pv-plan">🚀 ' + _t('discovery.preview.planTrip') + '</button>'
      + '<button type="button" class="dp-pv-btn" id="dp-pv-map">🗺️ ' + _t('discovery.preview.viewMap') + '</button>'
      + '</div>'
      + '</div>'
      + '</div>';
  }

  function _renderPreview(container, x) {
    var panel = container.querySelector('#dp-preview');
    var content = container.querySelector('#dp-preview-content');
    var placeholder = container.querySelector('#dp-preview-placeholder');
    if (!panel || !content || !placeholder) return;

    placeholder.classList.add('hidden');
    content.classList.remove('hidden');
    panel.classList.add('dp-preview-active');

    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '';
    var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var thumb = _thumbForPlace(p);
    var cat = x.cat;
    var hero = _heroForCat(cat);
    var accent = _accentForCat(cat);
    var tags = (p && Array.isArray(p.tags)) ? p.tags.slice(0, 5) : [];
    var distStr = _distLabel(x.dist);

    var heroEl = container.querySelector('#dp-pv-hero');
    if (heroEl) {
      heroEl.style.background = hero;
      heroEl.innerHTML = '<span class="dp-pv-emoji">' + _esc(thumb) + '</span><span class="dp-pv-cat" style="background:' + accent + '">' + _esc(cat) + '</span>';
    }
    var nameEl = container.querySelector('#dp-pv-name');
    if (nameEl) nameEl.textContent = name;
    var locEl = container.querySelector('#dp-pv-loc');
    if (locEl) locEl.textContent = loc || (x.place && typeof x.place.lat === 'number' ? x.place.lat.toFixed(3) + '°, ' + x.place.lon.toFixed(3) + '°' : '');
    var distEl = container.querySelector('#dp-pv-dist');
    if (distEl) distEl.textContent = distStr || '--';

    var tagsEl = container.querySelector('#dp-pv-tags');
    if (tagsEl) {
      tagsEl.innerHTML = '';
      for (var j = 0; j < tags.length; j++) {
        tagsEl.innerHTML += '<span class="dp-tag dp-pv-tag">' + _esc(String(tags[j])) + '</span>';
      }
    }

    // Store current card data on the preview for action buttons
    panel.dataset.pvName = name;
    if (x.place && typeof x.place.lat === 'number') panel.dataset.pvLat = String(x.place.lat);
    if (x.place && typeof x.place.lon === 'number') panel.dataset.pvLon = String(x.place.lon);
  }

  function _clearPreview(container) {
    var panel = container.querySelector('#dp-preview');
    var content = container.querySelector('#dp-preview-content');
    var placeholder = container.querySelector('#dp-preview-placeholder');
    if (!panel || !content || !placeholder) return;
    content.classList.add('hidden');
    placeholder.classList.remove('hidden');
    panel.classList.remove('dp-preview-active');
    panel.dataset.pvName = '';
    panel.dataset.pvLat = '';
    panel.dataset.pvLon = '';
  }

  // ── Build the full panel ────────────────────────────────────────────────
  function _buildHtml() {
    var raw = _buildPlaceList();
    var list = _filterAndSort(raw);
    var total = _places.length;
    var homeName = _home.name || 'Your area';

    var html = '<div class="dp-root" id="' + PANEL_ID + '">';

    // ══════════════════════════════════════════════════════════════════
    // CONDENSED — always rendered (CSS hides when .fullscreen active)
    // ══════════════════════════════════════════════════════════════════
    html += '<div class="sheet-condensed">';
    html += _buildCondensedView(raw, list);
    html += '</div>';

    // ══════════════════════════════════════════════════════════════════
    // FULL — always rendered (CSS reveals when .fullscreen active)
    // ══════════════════════════════════════════════════════════════════
    html += '<div class="sheet-full-only">';

    // ── Hero banner (DISCOVER CTA is the primary action) ──
    html += _buildHeroBanner(raw);

    // ── Toolbar: search + sort (secondary, below the hero) ──
    html += '<div class="dp-toolbar">'
      + '<div class="dp-search-wrap">'
      + '<span class="dp-search-ico">🔍</span>'
      + '<input type="text" class="dp-search-input" id="dp-search" placeholder="' + _t('discovery.search.placeholder') + '" value="' + _escAttr(_searchFilter) + '" autocomplete="off">'
      + (_searchFilter ? '<button type="button" class="dp-search-clear" id="dp-search-clear" data-i18n="discovery.search.clear" aria-label="Clear search">✕</button>' : '')
      + '</div>'
      + '<div class="dp-toolbar-actions">'
      + '<button type="button" class="dp-view-btn' + (_view === 'grid' ? ' on' : '') + '" data-dp-view="grid" data-i18n="discovery.view.grid" title="Grid view" aria-label="Grid view">⊞</button>'
      + '<button type="button" class="dp-view-btn' + (_view === 'list' ? ' on' : '') + '" data-dp-view="list" data-i18n="discovery.view.list" title="List view" aria-label="List view">≡</button>'
      + '<select class="dp-sort" id="dp-sort" aria-label="Sort order">'
      + '<option value="distance-asc"' + (_sortField === 'distance' && _sortDir === 'asc' ? ' selected' : '') + '>📍 ' + _t('discovery.sort.nearest') + '</option>'
      + '<option value="distance-desc"' + (_sortField === 'distance' && _sortDir === 'desc' ? ' selected' : '') + '>📍 ' + _t('discovery.sort.farthest') + '</option>'
      + '<option value="name-asc"' + (_sortField === 'name' && _sortDir === 'asc' ? ' selected' : '') + '>🔤 ' + _t('discovery.sort.nameAsc') + '</option>'
      + '<option value="name-desc"' + (_sortField === 'name' && _sortDir === 'desc' ? ' selected' : '') + '>🔤 ' + _t('discovery.sort.nameDesc') + '</option>'
      + '</select>'
      + '</div>'
      + '</div>';

    // ── Category + radius chips ──
    html += '<div class="dp-chips">'
      + '<div class="dp-chip-group">' + _buildCategoryChips(raw) + '</div>'
      + '<div class="dp-chip-group dp-radius-group">' + _buildRadiusChips() + '</div>'
      + '</div>';

    // ── Body: grid/list + preview ──
    html += '<div class="dp-body">';

    if (list.length === 0) {
      html += '<div class="dp-main">' + (total === 0 ? _buildEmptyState() : _buildNoMatchState()) + '</div>';
    } else {
      html += '<div class="dp-main">';
      if (_view === 'list') {
        html += '<div class="dp-list" id="dp-list">';
        for (var li = 0; li < list.length; li++) html += _buildListRow(list[li], li);
        html += '</div>';
      } else {
        // Grid grouped by category
        if (_activeCat === 'all') {
          var groups = {};
          for (var gi = 0; gi < list.length; gi++) {
            var gc = list[gi].cat;
            if (!groups[gc]) groups[gc] = [];
            groups[gc].push(list[gi]);
          }
          var gKeys = Object.keys(groups).sort();
          for (var gk = 0; gk < gKeys.length; gk++) {
            var grp = groups[gKeys[gk]];
            var collapsed = _collapsedGroups[gKeys[gk]];
            html += '<div class="dp-grid-section' + (collapsed ? ' collapsed' : '') + '" data-dp-group="' + _escAttr(gKeys[gk]) + '">'
              + '<div class="dp-grid-section-head" data-dp-group-head="' + _escAttr(gKeys[gk]) + '">'
              + '<span class="dp-gsh-label"><span class="dp-gsh-ico">' + _esc(_thumbForPlace(grp[0].place)) + '</span> ' + _esc(gKeys[gk]) + '</span>'
              + '<span class="dp-gsh-count">' + grp.length + '</span>'
              + '<span class="dp-gsh-chevron">▾</span>'
              + '</div>'
              + '<div class="dp-grid-section-cards">';
            for (var ei = 0; ei < grp.length; ei++) html += _buildGridCard(grp[ei], ei);
            html += '</div></div>';
          }
        } else {
          html += '<div class="dp-grid" id="dp-grid">';
          for (var gdi = 0; gdi < list.length; gdi++) html += _buildGridCard(list[gdi], gdi);
          html += '</div>';
        }
      }
      html += '</div>';
      // ── Preview sidebar ──
      html += _buildPreviewSidebar();
    }

    html += '</div>';

    // ── Footer ──
    var showing = list.length;
    html += '<div class="dp-footer">'
      + '<span><span data-i18n="discovery.footer.showing">Showing</span> ' + showing + ' <span data-i18n="discovery.footer.of">of</span> ' + total + ' <span data-i18n="' + (total === 1 ? 'discovery.footer.destination' : 'discovery.footer.destinations') + '">destination' + (total === 1 ? '' : 's') + '</span></span>'
      + '<span data-i18n="discovery.footer.ready">🔄 Ready</span>'
      + '</div>';

    html += '</div>'; // .sheet-full-only
    html += '</div>'; // .dp-root

    return { html: html, raw: raw, list: list };
  }

  // ── Event binding ──────────────────────────────────────────────────────
  function _bindEvents(container, data) {
    // ── Full-screen mode: See All, collapse back, Discover CTA ─────────
    var seeAllBtn = container.querySelector('[data-dp-see-all]');
    if (seeAllBtn) {
      seeAllBtn.addEventListener('click', function () {
        // Enter fullscreen — CSS .sheet-full-only reveals the full view.
        try {
          var wrapper = container.closest('.rail-sheet-wrapper');
          if (wrapper) wrapper.classList.add('fullscreen');
        } catch (_) {}
      });
    }
    var collapseBtn = container.querySelector('[data-dp-collapse]');
    if (collapseBtn) {
      collapseBtn.addEventListener('click', function () {
        // Exit fullscreen — CSS hides .sheet-full-only, reveals condensed.
        try {
          var wrapper = container.closest('.rail-sheet-wrapper');
          if (wrapper) wrapper.classList.remove('fullscreen');
        } catch (_) {}
      });
    }
    var discoverBtn = container.querySelector('[data-dp-discover]');
    if (discoverBtn) {
      discoverBtn.addEventListener('click', function () {
        if (discoverBtn.disabled) return;
        discoverBtn.disabled = true;
        discoverBtn.classList.add('dp-hero-cta-loading');
        // Brief delay for visual feedback, then sync-refresh.
        // _softRefresh re-reads places via _readPlaces() which tries
        // FavoritePlacesRepository synchronously (no await), then
        // falls back to localStorage. Never hangs unlike the async
        // appDataStore.refresh() → repo.getAll() MongoDB path.
        setTimeout(function () {
          discoverBtn.disabled = false;
          discoverBtn.classList.remove('dp-hero-cta-loading');
          _softRefresh(container);
        }, 400);
      });
    }

    // Search input (debounced to avoid full-document i18n walk on every keystroke)
    var searchEl = container.querySelector('#dp-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        _searchFilter = searchEl.value;
        if (_searchTimer) clearTimeout(_searchTimer);
        _searchTimer = setTimeout(function () { _softRefresh(container); }, 220);
      });
    }
    var clearBtn = container.querySelector('#dp-search-clear');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        _searchFilter = '';
        _softRefresh(container);
      });
    }

    // Sort select
    var sortEl = container.querySelector('#dp-sort');
    if (sortEl) {
      sortEl.addEventListener('change', function () {
        var v = sortEl.value;
        var parts = v.split('-');
        _sortField = parts[0];
        _sortDir = parts[1] || 'asc';
        _saveViewState();
        _softRefresh(container);
      });
    }

    // View toggle buttons
    var viewBtns = container.querySelectorAll('[data-dp-view]');
    viewBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        _view = btn.dataset.dpView;
        _saveViewState();
        _softRefresh(container);
      });
    });

    // Category chips — click + Enter/Space for keyboard
    var catChips = container.querySelectorAll('[data-dp-cat]');
    catChips.forEach(function (chip) {
      var activate = function () {
        _activeCat = chip.dataset.dpCat;
        _saveViewState();
        _softRefresh(container);
      };
      chip.addEventListener('click', activate);
      chip.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
    });

    // Radius chips — click + Enter/Space, guarded by home location
    var radChips = container.querySelectorAll('[data-dp-radius]');
    radChips.forEach(function (chip) {
      if (chip.classList.contains('dp-radius-disabled')) return;
      var activate = function () {
        _radius = Number(chip.dataset.dpRadius) || 0;
        _saveViewState();
        _softRefresh(container);
      };
      chip.addEventListener('click', activate);
      chip.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
    });

    // Clear filters button (no-match state)
    var clearFiltersBtn = container.querySelector('[data-dp-clear-filters]');
    if (clearFiltersBtn) {
      clearFiltersBtn.addEventListener('click', function () {
        _activeCat = 'all';
        _radius = 0;
        _searchFilter = '';
        _sortField = 'distance';
        _sortDir = 'asc';
        _collapsedGroups = {};
        _saveViewState();
        _saveCollapse();
        _softRefresh(container);
      });
    }

    // Empty state "Open Map" CTA — wired as data attribute (replaces
    // the fragile inline onclick with proper event binding).
    var openMapBtn = container.querySelector('[data-dp-open-map]');
    if (openMapBtn) {
      openMapBtn.addEventListener('click', function () {
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('map');
          }
        } catch (_) {}
      });
    }

    // Card clicks → pin/unpin the preview sidebar (select-location is
    // handled by the "Plan Trip Here" button in the preview, matching
    // the WidgetsPanel pattern: click to pin, sidebar for actions).
    var cards = container.querySelectorAll('[data-dp-card]');

    // Preview: hover on cards
    cards.forEach(function (card) {
      card.addEventListener('mouseenter', function () {
        // Only preview-hover when the full view is visible (wrapper has .fullscreen).
        var isFullView = false;
        try { var w = container.closest('.rail-sheet-wrapper'); isFullView = w && w.classList.contains('fullscreen'); } catch (_) {}
        if (_pinnedWidget || !isFullView) return;
        var idx = parseInt(card.dataset.index, 10);
        if (isNaN(idx)) return;
        if (_previewTimer) clearTimeout(_previewTimer);
        _previewTimer = setTimeout(function () {
          var x = data.list[idx];
          if (x && !_pinnedWidget) _renderPreview(container, x);
        }, 280);
      });
      card.addEventListener('mouseleave', function () {
        if (_pinnedWidget) return;
        if (_previewTimer) clearTimeout(_previewTimer);
        _previewTimer = setTimeout(function () {
          if (!_pinnedWidget) _clearPreview(container);
        }, 120);
      });
      // Click to pin/unpin preview (merges the old select-location path
      // — card click now only manages preview state; plan-trip action
      // lives in the preview sidebar's "Plan Trip Here" button).
      card.addEventListener('click', function (e) {
        if (e.target.closest('#dp-preview') || e.target.closest('.dp-pv-btn')) return;
        // Condensed card: enter fullscreen + pin this card's preview.
        // CSS reveals .sheet-full-only; we render the preview immediately.
        var wrap = container.closest('.rail-sheet-wrapper');
        var isFullView = wrap && wrap.classList.contains('fullscreen');
        if (!isFullView) {
          if (wrap) wrap.classList.add('fullscreen');
          _pinnedWidget = card.dataset.dpCard;
          var expIdx = parseInt(card.dataset.index, 10);
          if (!isNaN(expIdx) && data.list[expIdx]) {
            _renderPreview(container, data.list[expIdx]);
          }
          return;
        }
        var idx = parseInt(card.dataset.index, 10);
        if (isNaN(idx)) return;
        var x = data.list[idx];
        if (!x) return;
        if (_pinnedWidget === card.dataset.dpCard) {
          _pinnedWidget = null;
          _clearPreview(container);
        } else {
          _pinnedWidget = card.dataset.dpCard;
          _renderPreview(container, x);
        }
      });
    });

    // Grid section collapse
    var sectionHeads = container.querySelectorAll('[data-dp-group-head]');
    sectionHeads.forEach(function (head) {
      head.addEventListener('click', function () {
        var section = head.closest('.dp-grid-section');
        if (!section) return;
        section.classList.toggle('collapsed');
        var group = head.dataset.dpGroupHead;
        _collapsedGroups[group] = section.classList.contains('collapsed');
        _saveCollapse();
      });
    });

    // Preview action buttons
    var planBtn = container.querySelector('#dp-pv-plan');
    if (planBtn) {
      planBtn.addEventListener('click', function () {
        var panel = container.querySelector('#dp-preview');
        if (!panel) return;
        var name = panel.dataset.pvName || '';
        if (name && typeof window.globalSelectLocation === 'function') {
          var lat = panel.dataset.pvLat ? parseFloat(panel.dataset.pvLat) : null;
          var lon = panel.dataset.pvLon ? parseFloat(panel.dataset.pvLon) : null;
          try { window.globalSelectLocation(name, isNaN(lat) ? null : lat, isNaN(lon) ? null : lon); } catch (_) {}
        }
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
            window.globalRightInspector.close();
          }
        } catch (_) {}
      });
    }
    var mapBtn = container.querySelector('#dp-pv-map');
    if (mapBtn) {
      mapBtn.addEventListener('click', function () {
        var panel = container.querySelector('#dp-preview');
        if (!panel) return;
        var name = panel.dataset.pvName || '';
        var lat = panel.dataset.pvLat ? parseFloat(panel.dataset.pvLat) : NaN;
        var lon = panel.dataset.pvLon ? parseFloat(panel.dataset.pvLon) : NaN;
        if (!isNaN(lat) && !isNaN(lon) && typeof window.globalOpenMap === 'function') {
          window.globalOpenMap(name, lat, lon);
        }
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('map');
          }
        } catch (_) {}
      });
    }

  }

  // ── Soft refresh (DOM-only — no full remount) ───────────────────────────
  function _softRefresh(container) {
    if (!container) return;
    var result = _buildHtml();
    container.innerHTML = result.html;
    _bindEvents(container, result);
    _applyI18n(container);

    // Restore pinned preview (only when full view is visible).
    if (_pinnedWidget) {
      var _wrap = container.closest('.rail-sheet-wrapper');
      if (_wrap && !_wrap.classList.contains('fullscreen')) { _pinnedWidget = null; return; }
      var pinnedEl = container.querySelector('[data-dp-card="' + _pinnedWidget + '"]');
      if (pinnedEl) {
        var pidx = parseInt(pinnedEl.dataset.index, 10);
        if (!isNaN(pidx) && result.list[pidx]) _renderPreview(container, result.list[pidx]);
      } else {
        _pinnedWidget = null;
      }
    }
  }

  // ── Mount / Unmount ─────────────────────────────────────────────────────
  function mount(slotEl, props) {
    if (!slotEl) return;
    var result = _buildHtml();
    slotEl.innerHTML = result.html;
    _bindEvents(slotEl, result);
    _applyI18n(slotEl);
  }

  function unmount() {
    _pinnedWidget = null;
    if (_previewTimer) { clearTimeout(_previewTimer); _previewTimer = null; }
    if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null; }
  }

  // ── CSS injection (scoped to the panel via .dp-root) ────────────────────
  var _cssInjected = false;
  function _injectCss() {
    if (_cssInjected) return;
    if (typeof document === 'undefined') return;
    _cssInjected = true;
    var style = document.createElement('style');
    style.id = 'dp-discovery-styles';
    style.textContent = [
      '.dp-root { display: flex; flex-direction: column; height: 100%; font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif; -webkit-font-smoothing: antialiased; color: var(--text-primary, #f8fafc); overflow: hidden; }',

      /* ── Hero banner (full-screen mode) ── */
      '.dp-hero-banner { position: relative; flex-shrink: 0; overflow: hidden; }',
      '.dp-hero-bg { position: absolute; inset: 0; background: linear-gradient(160deg, rgba(6,182,212,0.12) 0%, rgba(16,185,129,0.06) 40%, rgba(139,92,246,0.08) 70%, rgba(245,158,11,0.04) 100%); z-index: 0; }',
      '.dp-hero-bg::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse 80% 60% at 50% 30%, rgba(6,182,212,0.08) 0%, transparent 70%); }',
      '.dp-hero-back { position: absolute; top: 12px; left: 12px; z-index: 2; width: 30px; height: 30px; border-radius: 8px; background: rgba(0,0,0,0.3); border: 1px solid rgba(255,255,255,0.08); color: var(--text-secondary, #94a3b8); font-size: 18px; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; line-height: 1; transition: all 0.15s ease; backdrop-filter: blur(6px); }',
      '.dp-hero-back:hover { background: rgba(255,255,255,0.08); color: var(--text-primary, #f8fafc); }',
      '.dp-hero-content { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 32px 24px 28px; }',
      '.dp-hero-compass { font-size: 48px; line-height: 1; margin-bottom: 12px; filter: drop-shadow(0 0 20px rgba(6,182,212,0.3)); animation: dp-compass-pulse 4s ease-in-out infinite; }',
      '@keyframes dp-compass-pulse { 0%,100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.08); opacity: 0.85; } }',
      '@media (prefers-reduced-motion: reduce) { .dp-hero-compass { animation: none; } }',
      '.dp-hero-heading { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 26px; letter-spacing: -0.5px; margin: 0 0 4px; color: var(--text-primary, #f8fafc); }',
      '.dp-hero-subtitle { font-size: 13px; color: var(--text-secondary, #94a3b8); margin: 0 0 16px; line-height: 1.5; max-width: 340px; }',
      '.dp-hero-location { display: flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 999px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); margin-bottom: 20px; font-size: 11px; }',
      '.dp-hero-loc-pin { font-size: 12px; }',
      '.dp-hero-loc-name { color: var(--text-primary, #f8fafc); font-weight: 700; }',
      '.dp-hero-loc-spots { color: var(--text-tertiary, #64748b); }',
      '.dp-hero-cta { display: flex; align-items: center; gap: 14px; width: 100%; max-width: 440px; padding: 16px 20px; border-radius: 16px; border: 2px solid rgba(6,182,212,0.35); background: linear-gradient(135deg, rgba(6,182,212,0.14) 0%, rgba(16,185,129,0.08) 100%); cursor: pointer; transition: all 0.25s cubic-bezier(0.25,0.8,0.25,1); text-align: left; box-shadow: 0 8px 32px rgba(6,182,212,0.12); position: relative; overflow: hidden; }',
      '.dp-hero-cta::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse 60% 100% at 50% 0%, rgba(6,182,212,0.20) 0%, transparent 70%); opacity: 0; transition: opacity 0.3s ease; }',
      '.dp-hero-cta:hover { border-color: rgba(6,182,212,0.6); transform: translateY(-2px); box-shadow: 0 14px 40px rgba(6,182,212,0.20); }',
      '.dp-hero-cta:hover::before { opacity: 1; }',
      '.dp-hero-cta-ico { font-size: 28px; line-height: 1; flex-shrink: 0; position: relative; z-index: 1; }',
      '.dp-hero-cta-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; position: relative; z-index: 1; }',
      '.dp-hero-cta-label { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 15px; color: var(--accent, #06b6d4); letter-spacing: -0.2px; }',
      '.dp-hero-cta-hint { font-size: 11px; color: var(--text-tertiary, #64748b); }',
      '.dp-hero-cta-arrow { font-size: 20px; color: var(--accent, #06b6d4); opacity: 0.6; flex-shrink: 0; position: relative; z-index: 1; transition: all 0.15s ease; }',
      '.dp-hero-cta:hover .dp-hero-cta-arrow { opacity: 1; transform: translateX(3px); }',
      '.dp-hero-cta-loading { opacity: 0.6; pointer-events: none; cursor: wait; }',
      '.dp-hero-cta-loading .dp-hero-cta-ico { animation: dp-spin-pulse 0.8s ease-in-out infinite; }',
      '@keyframes dp-spin-pulse { 0%,100% { transform: scale(1) rotate(0deg); opacity: 1; } 50% { transform: scale(0.85) rotate(10deg); opacity: 0.5; } }',

      /* ── Condensed view (rail / inspector sidebar) ── */
      '.dp-condensed-head { padding: 14px 16px 8px; flex-shrink: 0; }',
      '.dp-condensed-title { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 16px; display: flex; align-items: center; gap: 8px; }',
      '.dp-condensed-ico { font-size: 20px; }',
      '.dp-condensed-sub { font-size: 11px; color: var(--text-secondary, #94a3b8); margin-top: 3px; }',
      '.dp-condensed-list { flex: 1; display: flex; flex-direction: column; gap: 2px; padding: 0 16px; overflow-y: auto; }',
      '.dp-condensed-card { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; cursor: pointer; transition: all 0.15s ease; border: 1px solid transparent; }',
      '.dp-condensed-card:hover { background: rgba(255,255,255,0.04); border-color: rgba(255,255,255,0.06); }',
      '.dp-cc-thumb { width: 38px; height: 38px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0; }',
      '.dp-cc-body { flex: 1; min-width: 0; }',
      '.dp-cc-name { font-weight: 700; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dp-cc-meta { font-size: 10px; color: var(--text-secondary, #94a3b8); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dp-cc-cat { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; flex-shrink: 0; }',
      '.dp-cc-dist { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 13px; color: var(--accent, #06b6d4); flex-shrink: 0; min-width: 42px; text-align: right; }',
      '.dp-cc-dist-na { color: var(--text-tertiary, #64748b); }',
      '.dp-condensed-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 28px 16px; text-align: center; gap: 8px; }',
      '.dp-condensed-empty-ico { font-size: 28px; opacity: 0.4; }',
      '.dp-condensed-empty-text { font-size: 12px; color: var(--text-tertiary, #64748b); }',
      '.dp-condensed-foot { padding: 10px 16px 14px; flex-shrink: 0; border-top: 1px solid var(--border-mockup, rgba(255,255,255,0.08)); margin-top: auto; }',
      '.dp-see-all-btn { width: 100%; padding: 10px 0; border-radius: 10px; border: 1px solid rgba(6,182,212,0.25); background: linear-gradient(135deg, rgba(6,182,212,0.10) 0%, rgba(16,185,129,0.05) 100%); color: var(--accent, #06b6d4); font-size: 12px; font-weight: 800; cursor: pointer; font-family: inherit; transition: all 0.15s ease; display: flex; align-items: center; justify-content: center; gap: 6px; }',
      '.dp-see-all-btn:hover { border-color: rgba(6,182,212,0.5); background: rgba(6,182,212,0.16); box-shadow: 0 4px 16px rgba(6,182,212,0.12); }',
      '.dp-see-all-arrow { transition: transform 0.15s ease; font-size: 14px; }',
      '.dp-see-all-btn:hover .dp-see-all-arrow { transform: translateX(3px); }',

      /* ── Header ── */
      '.dp-header { padding: 16px 20px 10px; border-bottom: 1px solid var(--border-mockup, rgba(255,255,255,0.08)); flex-shrink: 0; }',
      '.dp-header-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 4px; }',
      '.dp-header-title { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 18px; letter-spacing: -0.2px; display: flex; align-items: center; gap: 8px; }',
      '.dp-header-ico { font-size: 22px; }',
      '.dp-header-actions { display: flex; gap: 4px; }',
      '.dp-view-btn { width: 32px; height: 32px; border-radius: 8px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); color: var(--text-secondary, #94a3b8); cursor: pointer; font-size: 15px; display: flex; align-items: center; justify-content: center; transition: all 0.15s ease; padding: 0; line-height: 1; }',
      '.dp-view-btn:hover { background: rgba(255,255,255,0.08); color: var(--text-primary, #f8fafc); }',
      '.dp-view-btn.on { background: rgba(6,182,212,0.15); border-color: rgba(6,182,212,0.35); color: var(--accent, #06b6d4); }',
      '.dp-header-sub { font-size: 12px; color: var(--text-secondary, #94a3b8); }',
      '.dp-hs-pin { margin-right: 2px; }',

      /* ── Toolbar ── */
      '.dp-toolbar { display: flex; gap: 8px; padding: 10px 20px; align-items: center; flex-shrink: 0; }',
      '.dp-toolbar-actions { display: flex; gap: 6px; align-items: center; flex-shrink: 0; }',
      '.dp-search-wrap { flex: 1; display: flex; align-items: center; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 0 10px; transition: border-color 0.15s; }',
      '.dp-search-wrap:focus-within { border-color: var(--accent, #06b6d4); }',
      '.dp-search-ico { font-size: 14px; opacity: 0.5; flex-shrink: 0; }',
      '.dp-search-input { flex: 1; background: none; border: none; padding: 9px 8px; color: var(--text-primary, #f8fafc); font-size: 12px; font-family: inherit; outline: none; }',
      '.dp-search-input::placeholder { color: var(--text-tertiary, #64748b); }',
      '.dp-search-clear { background: none; border: none; color: var(--text-tertiary, #64748b); cursor: pointer; font-size: 14px; padding: 0 4px; line-height: 1; }',
      '.dp-search-clear:hover { color: var(--text-primary, #f8fafc); }',
      '.dp-sort { background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; color: var(--text-secondary, #94a3b8); padding: 9px 10px; font-size: 11px; font-family: inherit; cursor: pointer; outline: none; }',
      '.dp-sort:focus { border-color: var(--accent, #06b6d4); }',

      /* ── Chips ── */
      '.dp-chips { display: flex; flex-direction: column; gap: 8px; padding: 0 20px 12px; flex-shrink: 0; }',
      '.dp-chip-group { display: flex; gap: 6px; flex-wrap: wrap; }',
      '.dp-chip { display: inline-flex; align-items: center; gap: 4px; padding: 4px 11px; border-radius: 999px; font-size: 10.5px; font-weight: 700; cursor: pointer; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03); color: var(--text-secondary, #94a3b8); transition: all 0.15s ease; user-select: none; }',
      '.dp-chip:hover { border-color: rgba(255,255,255,0.20); color: var(--text-primary, #f8fafc); }',
      '.dp-chip.on { background: var(--accent, #06b6d4); color: #04121a; border-color: var(--accent, #06b6d4); font-weight: 800; }',
      '.dp-chip em { font-style: normal; opacity: 0.6; font-weight: 600; font-size: 9.5px; }',
      '.dp-chip.on em { opacity: 0.75; }',
      '.dp-radius-group .dp-chip.on { background: rgba(245,158,11,0.18); color: #fbbf24; border-color: rgba(245,158,11,0.35); }',
      '.dp-radius-disabled { opacity: 0.35; pointer-events: none; cursor: not-allowed; }',

      /* ── Body ── */
      '.dp-body { display: flex; flex: 1; min-height: 0; overflow: hidden; }',
      '.dp-main { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 0 20px 12px; }',

      /* ── Grid ── */
      '.dp-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }',
      '.dp-grid-section { margin-bottom: 16px; }',
      '.dp-grid-section-head { display: flex; align-items: center; gap: 8px; padding: 6px 0 8px; cursor: pointer; user-select: none; }',
      '.dp-grid-section-head:hover .dp-gsh-label { color: var(--text-primary, #f8fafc); }',
      '.dp-gsh-label { font-family: "Outfit", sans-serif; font-weight: 800; font-size: 11px; letter-spacing: 0.6px; text-transform: uppercase; color: var(--text-secondary, #94a3b8); display: flex; align-items: center; gap: 6px; }',
      '.dp-gsh-ico { font-size: 14px; }',
      '.dp-gsh-count { font-size: 10px; color: var(--text-tertiary, #64748b); background: rgba(255,255,255,0.04); padding: 2px 7px; border-radius: 999px; font-weight: 700; }',
      '.dp-gsh-chevron { font-size: 9px; opacity: 0.35; transition: transform 0.2s; margin-left: auto; }',
      '.dp-grid-section.collapsed .dp-gsh-chevron { transform: rotate(-90deg); }',
      '.dp-grid-section.collapsed .dp-grid-section-cards { display: none; }',
      '.dp-grid-section-cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }',
      '@media (max-width: 900px) { .dp-grid, .dp-grid-section-cards { grid-template-columns: repeat(2, 1fr); } }',
      '@media (max-width: 600px) { .dp-grid, .dp-grid-section-cards { grid-template-columns: 1fr; } }',

      /* ── Grid card ── */
      '.dp-card { background: var(--glass-strong, rgba(7,10,19,0.75)); border: 1px solid var(--border-mockup, rgba(255,255,255,0.08)); border-radius: var(--radius-lg, 16px); overflow: hidden; cursor: pointer; transition: all 0.2s cubic-bezier(0.25,0.8,0.25,1); }',
      '.dp-card:hover { transform: translateY(-2px); border-color: rgba(255,255,255,0.20); box-shadow: 0 12px 30px rgba(6,182,212,0.10); }',
      '.dp-card-hero { height: 110px; display: flex; align-items: center; justify-content: center; position: relative; }',
      '.dp-card-cat-badge { position: absolute; top: 8px; right: 8px; padding: 2px 8px; border-radius: 6px; font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; color: #fff; }',
      '.dp-card-emoji { font-size: 40px; line-height: 1; }',
      '.dp-card-body { padding: 12px; display: flex; flex-direction: column; gap: 3px; }',
      '.dp-card-name { font-family: "Outfit", sans-serif; font-weight: 800; font-size: 13px; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dp-card-loc { font-size: 10px; color: var(--text-secondary, #94a3b8); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dp-card-dist { display: flex; align-items: baseline; gap: 3px; margin-top: 4px; }',
      '.dp-dist-num { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 16px; color: var(--text-primary, #f8fafc); }',
      '.dp-dist-unit { font-size: 9px; color: var(--text-tertiary, #64748b); font-weight: 700; text-transform: uppercase; }',
      '.dp-card-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }',
      '.dp-tag { display: inline-flex; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.06); padding: 1px 7px; border-radius: 999px; font-size: 9px; color: var(--text-secondary, #94a3b8); }',

      /* ── List ── */
      '.dp-list { display: flex; flex-direction: column; gap: 4px; }',
      '.dp-row { display: flex; align-items: center; gap: 12px; padding: 10px 12px; background: rgba(255,255,255,0.02); border: 1px solid rgba(255,255,255,0.04); border-radius: 10px; cursor: pointer; transition: all 0.15s ease; }',
      '.dp-row:hover { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.10); }',
      '.dp-row-emoji { width: 36px; height: 36px; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0; }',
      '.dp-row-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }',
      '.dp-row-name { font-weight: 800; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dp-row-loc { font-size: 10px; color: var(--text-secondary, #94a3b8); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dp-row-cat { font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; flex-shrink: 0; }',
      '.dp-row-dist { font-size: 12px; font-weight: 800; color: var(--text-primary, #f8fafc); flex-shrink: 0; }',

      /* ── Preview sidebar ── */
      '.dp-preview { width: 240px; flex-shrink: 0; border-left: 1px solid var(--border-mockup, rgba(255,255,255,0.08)); background: rgba(15,23,42,0.3); display: flex; flex-direction: column; padding: 16px; overflow-y: auto; transition: opacity 0.2s ease; opacity: 0.5; }',
      '.dp-preview.dp-preview-active { opacity: 1; }',
      '.dp-preview-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; flex: 1; text-align: center; padding: 20px; }',
      '.dp-pv-empty-ico { font-size: 36px; opacity: 0.4; }',
      '.dp-pv-empty-text { font-size: 11px; color: var(--text-tertiary, #64748b); line-height: 1.5; }',
      '.dp-preview-content { flex: 1; display: flex; flex-direction: column; }',
      '.dp-pv-hero { height: 100px; border-radius: 12px; display: flex; align-items: center; justify-content: center; position: relative; margin-bottom: 12px; }',
      '.dp-pv-emoji { font-size: 42px; line-height: 1; }',
      '.dp-pv-cat { position: absolute; top: 8px; right: 8px; padding: 2px 8px; border-radius: 6px; font-size: 9px; font-weight: 800; color: #fff; }',
      '.dp-pv-name { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 16px; margin-bottom: 4px; }',
      '.dp-pv-loc { font-size: 11px; color: var(--text-secondary, #94a3b8); margin-bottom: 10px; }',
      '.dp-pv-dist-wrap { display: flex; align-items: baseline; gap: 4px; margin-bottom: 12px; }',
      '.dp-pv-dist { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 22px; color: var(--accent, #06b6d4); }',
      '.dp-pv-dist-from { font-size: 10px; color: var(--text-tertiary, #64748b); }',
      '.dp-pv-tags { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 16px; }',
      '.dp-pv-tag { font-size: 9.5px; }',
      '.dp-pv-actions { display: flex; flex-direction: column; gap: 6px; margin-top: auto; }',
      '.dp-pv-btn { width: 100%; padding: 9px 12px; border-radius: 10px; font-size: 11px; font-weight: 800; cursor: pointer; font-family: inherit; border: 1px solid rgba(255,255,255,0.10); background: rgba(255,255,255,0.04); color: var(--text-secondary, #94a3b8); transition: all 0.15s ease; text-align: center; }',
      '.dp-pv-btn:hover { background: rgba(255,255,255,0.08); color: var(--text-primary, #f8fafc); }',
      '.dp-pv-btn-primary { background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff; border-color: rgba(16,185,129,0.3); box-shadow: 0 4px 14px rgba(16,185,129,0.3); }',
      '.dp-pv-btn-primary:hover { filter: brightness(1.08); transform: translateY(-1px); }',
      '@media (max-width: 800px) { .dp-preview { display: none; } }',

      /* ── Empty state ── */
      '.dp-empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 48px 20px; }',
      '.dp-empty-hero { width: 100px; height: 100px; border-radius: 24px; background: linear-gradient(135deg, rgba(6,182,212,0.12) 0%, rgba(16,185,129,0.06) 100%); display: flex; align-items: center; justify-content: center; margin-bottom: 16px; }',
      '.dp-empty-hero-sm { width: 72px; height: 72px; border-radius: 18px; }',
      '.dp-empty-ico { font-size: 40px; animation: dp-float 3s ease-in-out infinite; }',
      '@keyframes dp-float { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }',
      '@media (prefers-reduced-motion: reduce) { .dp-empty-ico { animation: none; } }',
      '.dp-empty-title { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 16px; margin-bottom: 6px; }',
      '.dp-empty-sub { font-size: 12px; color: var(--text-secondary, #94a3b8); line-height: 1.5; max-width: 320px; margin-bottom: 20px; }',
      '.dp-empty-cta { display: inline-flex; align-items: center; gap: 6px; padding: 10px 20px; border-radius: 10px; background: linear-gradient(135deg, #06b6d4 0%, #0891b2 100%); color: #fff; font-size: 12px; font-weight: 800; cursor: pointer; border: none; box-shadow: 0 4px 14px rgba(6,182,212,0.3); transition: all 0.15s ease; font-family: inherit; }',
      '.dp-empty-cta:hover { filter: brightness(1.08); transform: translateY(-1px); }',
      '.dp-empty-cta-sm { padding: 6px 14px; font-size: 11px; }',

      /* ── Footer ── */
      '.dp-footer { display: flex; align-items: center; justify-content: space-between; padding: 8px 20px; border-top: 1px solid var(--border-mockup, rgba(255,255,255,0.08)); font-size: 10.5px; color: var(--text-tertiary, #64748b); flex-shrink: 0; }',
      '.dp-footer-saved { color: var(--success, #10b981); font-weight: 700; opacity: 1; transition: opacity 0.6s ease; }',
      '.dp-footer-saved.dp-fade { opacity: 0; }',
      '.hidden { display: none !important; }'
    ].join('\n');
    document.head.appendChild(style);
  }

  // ── Exports ──────────────────────────────────────────────────────────────
  var DiscoveryPanel = {
    mount: function (slotEl, props) {
      _injectCss();
      mount(slotEl, props);
    },
    unmount: unmount,
    refresh: function (slotEl, props) {
      // CSS handles the condensed ↔ full toggle. The InspectorSlot's
      // ⛶ button just toggles .fullscreen on the wrapper — we don't
      // need to re-render. Content refresh (Discover CTA etc.) goes
      // through _softRefresh directly.
    },
    getContent: function () { return _buildHtml().html; }
  };

  if (typeof window !== 'undefined') {
    window.DiscoveryPanel = DiscoveryPanel;
  }
})();
