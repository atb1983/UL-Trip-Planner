/**
 * FavouritesPanel — full-screen favourites manager with big visual grid.
 * =========================================================================
 *
 * Rewrite matching the DiscoveryPanel pattern: big grid cards, search,
 * category filters, sort, preview sidebar, localStorage persistence.
 * Preserves all existing business logic from the original FavouritesPanel:
 *   - Add/edit via drawer form with RPC calls (addFavoritePlaceEnriched /
 *     updateFavoritePlace / deleteFavoritePlace)
 *   - appDataStore subscription for live updates
 *   - Home banner + edit-home flow
 *   - Trip Designer context (back-to-designer button, select-location click)
 *
 * Mount contract (InspectorSlot pattern):
 *   window.FavouritesPanel = { mount(slotEl, props), unmount(), refresh() }
 *
 * Conventions:
 *   - NO `import` statements (GAS include-pipeline gotcha)
 *   - Window-attached; IIFE for scope isolation
 *   - Glass theme tokens, Outfit headings, Inter body text
 */

(function () {
  'use strict';

  var PANEL_ID = 'fav-panel';
  var FAVOURITES_PANEL_ID = 'favourites';
  var VIS_KEY = 'td_fav_view';
  var CAT_KEY = 'td_fav_category';
  var SORT_KEY = 'td_fav_sort';
  var COLLAPSE_KEY = 'td_fav_collapsed';
  var _favUnsubscribe = null;

  // ── State ───────────────────────────────────────────────────────────────
  var _view = 'grid';
  var _activeCat = 'all';
  var _sortField = 'name';
  var _sortDir = 'asc';
  var _searchFilter = '';
  var _collapsedGroups = {};
  var _pinnedId = null;
  var _previewTimer = null;
  var _searchTimer = null;
  var _places = [];
  var _home = null;

  // ── Category hero mapping (same as DiscoveryPanel) ──────────────────────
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
    'Peak': 'rgba(139,92,246,1)', 'Mountain': 'rgba(139,92,246,1)', 'Lake': 'rgba(6,182,212,1)',
    'Water': 'rgba(6,182,212,1)', 'Camp': 'rgba(16,185,129,1)', 'Trail': 'rgba(245,158,11,1)',
    'Forest': 'rgba(16,185,129,1)', 'Desert': 'rgba(245,158,11,1)', 'Beach': 'rgba(6,182,212,1)',
    'Viewpoint': 'rgba(99,102,241,1)', 'Other': 'rgba(100,116,139,1)'
  };

  // ── Persistence ─────────────────────────────────────────────────────────
  function _loadState() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      var v = window.localStorage.getItem(VIS_KEY); if (v === 'list' || v === 'grid') _view = v;
      var c = window.localStorage.getItem(CAT_KEY); if (c) _activeCat = c;
      var s = window.localStorage.getItem(SORT_KEY); if (s) { try { var so = JSON.parse(s); if (so.field) _sortField = so.field; if (so.dir) _sortDir = so.dir; } catch (_) {} }
      var col = window.localStorage.getItem(COLLAPSE_KEY); if (col) { try { _collapsedGroups = JSON.parse(col) || {}; } catch (_) {} }
    } catch (_) {}
  }
  function _saveViewState() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(VIS_KEY, _view);
      window.localStorage.setItem(CAT_KEY, _activeCat);
      window.localStorage.setItem(SORT_KEY, JSON.stringify({ field: _sortField, dir: _sortDir }));
    } catch (_) {}
  }
  function _saveCollapse() {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return;
      window.localStorage.setItem(COLLAPSE_KEY, JSON.stringify(_collapsedGroups));
    } catch (_) {}
  }
  _loadState();

  // ── Escaping ────────────────────────────────────────────────────────────
  function _esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function _escAttr(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'); }

  // ── i18n helper ─────────────────────────────────────────────────────────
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

  // ── Data layer (preserved from original) ────────────────────────────────
  function _readPlaces() {
    if (typeof window === 'undefined') return [];
    try { var store = window.appDataStore; if (store && typeof store.getFavourites === 'function') return store.getFavourites(); } catch (_) {}
    return [];
  }
  function _homeLocation() {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      var coordRaw = window.localStorage.getItem('user_location_coords');
      var nameRaw = window.localStorage.getItem('user_location_name');
      if (coordRaw) { var coord = JSON.parse(coordRaw); if (coord && typeof coord.lat === 'number' && typeof coord.lon === 'number') return { lat: coord.lat, lon: coord.lon, name: nameRaw || '' }; }
      if (nameRaw) return { lat: null, lon: null, name: nameRaw };
    } catch (_) {}
    return null;
  }
  function _haversineKm(lat1, lon1, lat2, lon2) {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
    var R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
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
    if (thumb === '🏔️') return 'Peak'; if (thumb === '🏞️' || thumb === '💧') return 'Lake';
    if (thumb === '🌲') return 'Trail'; if (thumb === '🏖️') return 'Beach';
    if (thumb === '🏜️') return 'Desert'; if (thumb === '🏕️') return 'Camp';
    return 'Other';
  }
  function _heroForCat(cat) { return CAT_HERO[cat] || CAT_HERO['Other']; }
  function _accentForCat(cat) { return CAT_ACCENT[cat] || CAT_ACCENT['Other']; }
  function _distLabel(dist) { if (dist == null || !isFinite(dist)) return null; return dist < 10 ? dist.toFixed(1) : String(Math.round(dist)); }
  function _wikiForPlace(p) { if (p && p.wiki) return String(p.wiki); return ''; }
  function _notesForPlace(p) { if (p && p.notes) return String(p.notes); return ''; }
  function _excerptForPlace(p) { if (p && p.excerpt) return String(p.excerpt); return ''; }

  // ── Data processing ─────────────────────────────────────────────────────
  function _buildPlaceList() {
    _places = _readPlaces();
    _home = _homeLocation();
    return _places.map(function (p, i) {
      var d = null;
      if (_home && _home.lat != null && p && typeof p.lat === 'number' && typeof p.lon === 'number') d = _haversineKm(_home.lat, _home.lon, p.lat, p.lon);
      return { place: p, index: i, dist: d, cat: _catForPlace(p) };
    });
  }

  function _filterAndSort(list) {
    var filtered = list.slice();
    if (_activeCat !== 'all') filtered = filtered.filter(function (x) { return x.cat === _activeCat; });
    if (_searchFilter) {
      var q = _searchFilter.toLowerCase();
      filtered = filtered.filter(function (x) {
        var p = x.place;
        var name = (p && (p.name || p.locationName || p.city)) || '';
        var region = (p && p.region) || ''; var country = (p && p.country) || '';
        var tags = (p && Array.isArray(p.tags)) ? p.tags.join(' ') : '';
        return (name.toLowerCase().indexOf(q) >= 0 || region.toLowerCase().indexOf(q) >= 0 || country.toLowerCase().indexOf(q) >= 0 || tags.toLowerCase().indexOf(q) >= 0);
      });
    }
    if (_sortField === 'distance') {
      filtered.sort(function (a, b) { if (a.dist == null && b.dist == null) return 0; if (a.dist == null) return 1; if (b.dist == null) return -1; return _sortDir === 'asc' ? a.dist - b.dist : b.dist - a.dist; });
    } else {
      filtered.sort(function (a, b) {
        var na = ((a.place && (a.place.name || a.place.locationName || a.place.city)) || '').toLowerCase();
        var nb = ((b.place && (b.place.name || b.place.locationName || b.place.city)) || '').toLowerCase();
        return _sortDir === 'asc' ? na.localeCompare(nb) : nb.localeCompare(na);
      });
    }
    return filtered;
  }

  // ── Build helpers ────────────────────────────────────────────────────────
  function _buildCategoryChips(list) {
    var cats = {};
    for (var i = 0; i < list.length; i++) { var c = list[i].cat; cats[c] = (cats[c] || 0) + 1; }
    var keys = Object.keys(cats).sort();
    var html = '<span class="fav-chip' + (_activeCat === 'all' ? ' on' : '') + '" data-fav-cat="all" role="button" tabindex="0">All</span>';
    for (var k = 0; k < keys.length; k++) {
      var cat = keys[k];
      html += '<span class="fav-chip' + (_activeCat === cat ? ' on' : '') + '" data-fav-cat="' + _escAttr(cat) + '" role="button" tabindex="0">' + _esc(cat) + ' <em>' + cats[cat] + '</em></span>';
    }
    return html;
  }

  function _buildGridCard(x, idx) {
    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || ''; var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var thumb = _thumbForPlace(p), cat = x.cat;
    var hero = _heroForCat(cat), accent = _accentForCat(cat);
    var tags = (p && Array.isArray(p.tags)) ? p.tags.slice(0, 3) : [];
    var distStr = _distLabel(x.dist);
    var lat = (p && typeof p.lat === 'number') ? p.lat : null, lon = (p && typeof p.lon === 'number') ? p.lon : null;
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('fav-' + idx);
    var wiki = _wikiForPlace(p);

    var dataAttrs = 'data-fav-card="' + _escAttr(cardId) + '"'
      + ' data-name="' + _escAttr(name) + '"'
      + ' data-cat="' + _escAttr(cat) + '"'
      + ' data-index="' + idx + '"';
    if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
    if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

    var html = '<div class="fav-card" ' + dataAttrs + ' role="button" tabindex="0" aria-label="' + _escAttr(name) + '">'
      + '<div class="fav-card-hero" style="background:' + hero + '">'
      + '<span class="fav-card-badge" style="background:' + accent + '">' + _esc(cat) + '</span>'
      + '<span class="fav-card-emoji">' + _esc(thumb) + '</span>'
      + '</div>'
      + '<div class="fav-card-body">'
      + '<div class="fav-card-name">' + _esc(name) + '</div>';
    if (loc) html += '<div class="fav-card-loc">📍 ' + _esc(loc) + '</div>';
    else if (lat != null && lon != null) html += '<div class="fav-card-loc">📍 ' + lat.toFixed(3) + '°, ' + lon.toFixed(3) + '°</div>';
    if (distStr) html += '<div class="fav-card-dist"><span class="fav-dist-num">' + distStr + '</span><span class="fav-dist-unit">km</span></div>';
    if (tags.length) {
      html += '<div class="fav-card-tags">';
      for (var j = 0; j < tags.length; j++) html += '<span class="fav-tag">' + _esc(String(tags[j])) + '</span>';
      html += '</div>';
    }
    if (wiki) html += '<div class="fav-card-meta"><a href="' + _escAttr(wiki) + '" target="_blank" rel="noopener" class="fav-wiki-link">🌐 Wikipedia</a></div>';
    html += '</div>';
    // Action buttons: edit + delete
    html += '<div class="fav-card-actions">'
      + '<button type="button" class="fav-act-btn" data-fav-edit="' + _escAttr(cardId) + '" aria-label="Edit ' + _escAttr(name) + '" title="Edit">✏️</button>'
      + '<button type="button" class="fav-act-btn danger" data-fav-delete="' + _escAttr(cardId) + '" aria-label="Delete ' + _escAttr(name) + '" title="Delete">🗑️</button>'
      + '</div>';
    html += '</div>';
    return html;
  }

  function _buildListRow(x, idx) {
    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || ''; var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var thumb = _thumbForPlace(p), cat = x.cat, accent = _accentForCat(cat);
    var distStr = _distLabel(x.dist);
    var lat = (p && typeof p.lat === 'number') ? p.lat : null, lon = (p && typeof p.lon === 'number') ? p.lon : null;
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('fav-' + idx);

    var dataAttrs = 'data-fav-card="' + _escAttr(cardId) + '"'
      + ' data-name="' + _escAttr(name) + '"'
      + ' data-cat="' + _escAttr(cat) + '"'
      + ' data-index="' + idx + '"';
    if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
    if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

    var html = '<div class="fav-row" ' + dataAttrs + ' role="button" tabindex="0" aria-label="' + _escAttr(name) + '">'
      + '<span class="fav-row-emoji" style="background:' + _heroForCat(cat) + '">' + _esc(thumb) + '</span>'
      + '<span class="fav-row-info">'
      + '<span class="fav-row-name">' + _esc(name) + '</span>'
      + (loc ? '<span class="fav-row-loc">' + _esc(loc) + '</span>' : '')
      + '</span>'
      + '<span class="fav-row-cat" style="color:' + accent + '">' + _esc(cat) + '</span>'
      + (distStr ? '<span class="fav-row-dist">' + distStr + ' km</span>' : '')
      + '<button type="button" class="fav-act-btn" data-fav-edit="' + _escAttr(cardId) + '" aria-label="Edit" style="width:24px;height:24px;font-size:10px">✏️</button>'
      + '<button type="button" class="fav-act-btn danger" data-fav-delete="' + _escAttr(cardId) + '" aria-label="Delete" style="width:24px;height:24px;font-size:10px">🗑️</button>'
      + '</div>';
    return html;
  }

  function _buildEmptyState() {
    return '<div class="fav-empty">'
      + '<div class="fav-empty-hero"><span class="fav-empty-ico">⭐</span></div>'
      + '<div class="fav-empty-title" data-i18n="favourites.empty.title">No favourites saved</div>'
      + '<div class="fav-empty-sub" data-i18n="favourites.empty.sub">Save locations from the map or trip planner to build your favourites list.</div>'
      + '<button type="button" class="fav-empty-cta" data-fav-add-empty>➕ ' + _t('favourites.empty.cta') + '</button>'
      + '</div>';
  }

  function _buildNoMatchState() {
    return '<div class="fav-empty">'
      + '<div class="fav-empty-hero fav-empty-hero-sm"><span class="fav-empty-ico">🔍</span></div>'
      + '<div class="fav-empty-title" data-i18n="favourites.noMatch.title">No favourites match</div>'
      + '<div class="fav-empty-sub" data-i18n="favourites.noMatch.sub">Try adjusting your filters or search term.</div>'
      + '<button type="button" class="fav-empty-cta fav-empty-cta-sm" data-fav-clear-filters>' + _t('favourites.noMatch.clear') + '</button>'
      + '</div>';
  }

  // ── Preview sidebar ─────────────────────────────────────────────────────
  function _buildPreviewSidebar() {
    return '<div class="fav-preview" id="fav-preview">'
      + '<div class="fav-preview-placeholder" id="fav-preview-placeholder">'
      + '<span class="fav-pv-empty-ico">👆</span>'
      + '<span class="fav-pv-empty-text">' + _t('favourites.preview.placeholder') + '</span>'
      + '</div>'
      + '<div class="fav-preview-content hidden" id="fav-preview-content">'
      + '<div class="fav-pv-hero" id="fav-pv-hero"></div>'
      + '<div class="fav-pv-name" id="fav-pv-name"></div>'
      + '<div class="fav-pv-loc" id="fav-pv-loc"></div>'
      + '<div class="fav-pv-dist-wrap"><span class="fav-pv-dist" id="fav-pv-dist"></span><span class="fav-pv-dist-from"> from home</span></div>'
      + '<div class="fav-pv-tags" id="fav-pv-tags"></div>'
      + '<div class="fav-pv-actions" id="fav-pv-actions">'
      + '<button type="button" class="fav-pv-btn fav-pv-btn-primary" id="fav-pv-edit">✏️ ' + _t('favourites.preview.edit') + '</button>'
      + '<button type="button" class="fav-pv-btn fav-pv-btn-danger" id="fav-pv-delete">🗑️ ' + _t('favourites.preview.delete') + '</button>'
      + '</div>'
      + '</div>'
      + '</div>';
  }

  function _renderPreview(container, x) {
    var panel = container.querySelector('#fav-preview');
    var content = container.querySelector('#fav-preview-content');
    var placeholder = container.querySelector('#fav-preview-placeholder');
    if (!panel || !content || !placeholder) return;
    placeholder.classList.add('hidden'); content.classList.remove('hidden');
    panel.classList.add('fav-preview-active');

    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || ''; var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var thumb = _thumbForPlace(p), cat = x.cat;
    var hero = _heroForCat(cat), accent = _accentForCat(cat);
    var tags = (p && Array.isArray(p.tags)) ? p.tags.slice(0, 5) : [];
    var distStr = _distLabel(x.dist);
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : '';

    var heroEl = container.querySelector('#fav-pv-hero');
    if (heroEl) { heroEl.style.background = hero; heroEl.innerHTML = '<span class="fav-pv-emoji">' + _esc(thumb) + '</span><span class="fav-pv-cat" style="background:' + accent + '">' + _esc(cat) + '</span>'; }
    var nameEl = container.querySelector('#fav-pv-name'); if (nameEl) nameEl.textContent = name;
    var locEl = container.querySelector('#fav-pv-loc'); if (locEl) locEl.textContent = loc || '';
    var distEl = container.querySelector('#fav-pv-dist'); if (distEl) distEl.textContent = distStr || '--';
    var tagsEl = container.querySelector('#fav-pv-tags'); if (tagsEl) { tagsEl.innerHTML = ''; for (var j = 0; j < tags.length; j++) tagsEl.innerHTML += '<span class="fav-tag fav-pv-tag">' + _esc(String(tags[j])) + '</span>'; }
    panel.dataset.pvCardId = cardId; panel.dataset.pvName = name;
  }

  function _clearPreview(container) {
    var panel = container.querySelector('#fav-preview');
    var content = container.querySelector('#fav-preview-content');
    var placeholder = container.querySelector('#fav-preview-placeholder');
    if (!panel || !content || !placeholder) return;
    content.classList.add('hidden'); placeholder.classList.remove('hidden');
    panel.classList.remove('fav-preview-active');
    panel.dataset.pvCardId = ''; panel.dataset.pvName = '';
  }

  // ── Edit drawer (preserved from original — slide-in form panel) ─────────
  function _buildDrawerHtml() {
    return '<div class="fav-drawer" id="fav-drawer" aria-hidden="true">'
      + '<div class="fav-drawer-panel" role="dialog" aria-label="Edit favourite">'
      + '<div class="fav-drawer-head">'
      + '<button type="button" class="fav-drawer-back" data-fav-drawer-close aria-label="Back">‹</button>'
      + '<div class="fav-drawer-title" id="fav-drawer-title">Edit Favourite</div>'
      + '<button type="button" class="fav-drawer-x" data-fav-drawer-close aria-label="Close">✕</button>'
      + '</div>'
      + '<div class="fav-drawer-body">'
      + '<div class="fav-d-hero">'
      + '<div class="fav-d-hero-ico" id="fav-d-ico">⭐</div>'
      + '<div><div class="fav-d-hero-name" id="fav-d-name">Select a favourite</div>'
      + '<div class="fav-d-hero-loc" id="fav-d-loc"></div></div></div>'
      + '<div class="fav-d-block"><div class="fav-d-block-h">Details</div>'
      + '<div class="fav-d-fields">'
      + '<div class="fav-d-field"><span class="k">Name</span><input class="fav-d-input" id="fav-d-input-name"></div>'
      + '<div class="fav-d-field"><span class="k">Region</span><input class="fav-d-input" id="fav-d-input-region"></div>'
      + '<div class="fav-d-field"><span class="k">Latitude</span><input class="fav-d-input" id="fav-d-input-lat"></div>'
      + '<div class="fav-d-field"><span class="k">Longitude</span><input class="fav-d-input" id="fav-d-input-lon"></div>'
      + '</div></div>'
      + '<div class="fav-d-block"><div class="fav-d-block-h">Tags</div>'
      + '<div class="fav-d-tags" id="fav-d-tags"></div>'
      + '<input class="fav-d-input" id="fav-d-input-tags" placeholder="Tags (comma separated)"></div>'
      + '<div class="fav-d-block"><div class="fav-d-block-h">Wikipedia</div>'
      + '<input class="fav-d-input" id="fav-d-input-wiki" placeholder="https://en.wikipedia.org/wiki/..."></div>'
      + '<div class="fav-d-block"><div class="fav-d-block-h">Notes</div>'
      + '<textarea class="fav-d-input fav-d-notes-input" id="fav-d-input-notes" rows="3" placeholder="Add notes…"></textarea></div>'
      + '</div>'
      + '<div class="fav-drawer-foot">'
      + '<button type="button" class="btn danger" id="fav-d-delete">🗑 Delete</button>'
      + '<div style="flex:1"></div>'
      + '<button type="button" class="btn" data-fav-drawer-close>Cancel</button>'
      + '<button type="button" class="btn primary" data-fav-save>💾 Save</button>'
      + '</div></div></div>';
  }

  function _openEditDrawer(slotEl, place) {
    var drawer = slotEl.querySelector('#fav-drawer');
    if (!drawer || !place) return;
    var name = (place && (place.name || place.locationName || place.city)) || '';
    var lat = (place && typeof place.lat === 'number') ? String(place.lat) : '';
    var lon = (place && typeof place.lon === 'number') ? String(place.lon) : '';
    var title = drawer.querySelector('#fav-drawer-title');
    var dName = drawer.querySelector('#fav-d-name'); var dLoc = drawer.querySelector('#fav-d-loc');
    var dIco = drawer.querySelector('#fav-d-ico');
    var nameInput = drawer.querySelector('#fav-d-input-name'); var regionInput = drawer.querySelector('#fav-d-input-region');
    var latInput = drawer.querySelector('#fav-d-input-lat'); var lonInput = drawer.querySelector('#fav-d-input-lon');
    var wikiInput = drawer.querySelector('#fav-d-input-wiki'); var tagsEl = drawer.querySelector('#fav-d-tags');
    var tagsInput = drawer.querySelector('#fav-d-input-tags'); var notesInput = drawer.querySelector('#fav-d-input-notes');
    if (title) title.textContent = 'Edit Favourite';
    if (dName) dName.textContent = name;
    if (dLoc) dLoc.textContent = lat && lon ? Number(lat).toFixed(3) + '°, ' + Number(lon).toFixed(3) + '°' : '';
    if (dIco) dIco.textContent = _thumbForPlace(place);
    if (nameInput) nameInput.value = name;
    if (regionInput) regionInput.value = (place.region || place.country) || '';
    if (latInput) latInput.value = lat;
    if (lonInput) lonInput.value = lon;
    if (wikiInput) wikiInput.value = _wikiForPlace(place);
    var ptags = (place && Array.isArray(place.tags)) ? place.tags.filter(function (t) { return t != null && String(t).trim(); }).map(String) : [];
    if (tagsInput) tagsInput.value = ptags.join(', ');
    if (tagsEl) { tagsEl.innerHTML = ''; for (var i = 0; i < ptags.length; i++) tagsEl.innerHTML += '<span class="fav-d-tag">' + _esc(ptags[i]) + '</span>'; }
    if (notesInput) notesInput.value = _notesForPlace(place);
    drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
    if (nameInput) nameInput.focus();
  }

  function _openAddDrawer(slotEl) {
    var drawer = slotEl.querySelector('#fav-drawer');
    if (!drawer) return;
    var title = drawer.querySelector('#fav-drawer-title');
    var dName = drawer.querySelector('#fav-d-name'); var dLoc = drawer.querySelector('#fav-d-loc');
    var dIco = drawer.querySelector('#fav-d-ico');
    var nameInput = drawer.querySelector('#fav-d-input-name'); var regionInput = drawer.querySelector('#fav-d-input-region');
    var latInput = drawer.querySelector('#fav-d-input-lat'); var lonInput = drawer.querySelector('#fav-d-input-lon');
    var wikiInput = drawer.querySelector('#fav-d-input-wiki'); var tagsEl = drawer.querySelector('#fav-d-tags');
    var tagsInput = drawer.querySelector('#fav-d-input-tags'); var notesInput = drawer.querySelector('#fav-d-input-notes');
    if (title) title.textContent = 'Add location';
    if (dName) dName.textContent = 'New favourite';
    if (dLoc) dLoc.textContent = ''; if (dIco) dIco.textContent = '📍';
    ['nameInput','regionInput','latInput','lonInput','wikiInput','tagsInput','notesInput'].forEach(function (id) {
      var el = [{ nameInput: nameInput, regionInput: regionInput, latInput: latInput, lonInput: lonInput, wikiInput: wikiInput, tagsInput: tagsInput, notesInput: notesInput }][0][id];
      if (el) el.value = '';
    });
    if (tagsEl) tagsEl.innerHTML = '';
    drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
    if (nameInput) nameInput.focus();
  }

  // ── Condensed view (rail panel) ────────────────────────────────────────
  function _buildCondensedCard(x, idx) {
    var p = x.place;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '';
    var thumb = _thumbForPlace(p);
    var cat = x.cat;
    var accent = _accentForCat(cat);
    var distStr = _distLabel(x.dist);
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('fav-' + idx);

    return '<div class="fav-condensed-card" data-fav-card="' + _escAttr(cardId) + '" data-index="' + idx + '" role="button" tabindex="0">'
      + '<span class="fav-cc-thumb" style="background:' + _heroForCat(cat) + '">' + _esc(thumb) + '</span>'
      + '<div class="fav-cc-body">'
      + '<div class="fav-cc-name">' + _esc(name) + '</div>'
      + (region ? '<div class="fav-cc-meta">' + _esc(region) + '</div>' : '')
      + '</div>'
      + '<span class="fav-cc-cat" style="color:' + accent + '">' + _esc(cat) + '</span>'
      + (distStr ? '<span class="fav-cc-dist">' + distStr + ' km</span>' : '<span class="fav-cc-dist fav-cc-dist-na">--</span>')
      + '</div>';
  }

  function _buildCondensedView(raw, list) {
    var total = _places.length;
    var homeName = (_home && _home.name) || 'Your area';
    var show = list.slice(0, 4);

    var html = '<div class="fav-condensed-head">'
      + '<div class="fav-condensed-title"><span class="fav-condensed-ico">⭐</span> <span data-i18n="favourites.condensed.title">Favourites</span></div>'
      + '<div class="fav-condensed-sub"><span class="fav-hs-pin">📍</span> ' + _esc(homeName) + ' · ' + total + ' <span data-i18n="favourites.condensed.saved">saved</span></div>'
      + '</div>';

    html += '<div class="fav-condensed-list">';
    if (show.length === 0) {
      html += '<div class="fav-condensed-empty"><span class="fav-condensed-empty-ico">⭐</span>'
        + '<div class="fav-condensed-empty-text" data-i18n="favourites.condensed.empty">No favourites yet</div></div>';
    } else {
      for (var i = 0; i < show.length; i++) html += _buildCondensedCard(show[i], i);
    }
    html += '</div>';

    html += '<div class="fav-condensed-foot">'
      + '<button type="button" class="fav-see-all-btn" data-fav-see-all>'
      + '<span class="fav-see-all-inner">'
      + '<span class="fav-see-all-label"><span data-i18n="favourites.condensed.seeAll">Open All</span> ' + total + ' <span data-i18n="favourites.condensed.favourite' + (total === 1 ? '' : 's') + '">favourite' + (total === 1 ? '' : 's') + '</span></span>'
      + '</span>'
      + '<span class="fav-see-all-arrow">→</span>'
      + '</button>'
      + '</div>';

    return html;
  }

  // ── Build full panel ────────────────────────────────────────────────────
  function _buildHtml(props) {
    var raw = _buildPlaceList();
    var list = _filterAndSort(raw);
    var total = _places.length;
    var homeName = (_home && _home.name) || 'Home base';
    var designingContext = props && props.designingContext === true;

    var html = '<div class="fav-root" id="' + PANEL_ID + '">';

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

    // Back-to-designer banner
    if (designingContext) {
      html += '<div class="fav-td-banner"><button type="button" id="fav-back-to-td">← Back to Trip Designer</button></div>';
    }

    // ── Header ──
    html += '<div class="fav-header">'
      + '<div class="fav-header-top">'
      + '<div class="fav-header-title"><span class="fav-header-ico">⭐</span> ' + _t('favourites.header.title') + '</div>'
      + '<div class="fav-header-actions">'
      + '<button type="button" class="fav-view-btn' + (_view === 'grid' ? ' on' : '') + '" data-fav-view="grid" title="' + _t('favourites.view.grid') + '" aria-label="' + _t('favourites.view.grid') + '">⊞</button>'
      + '<button type="button" class="fav-view-btn' + (_view === 'list' ? ' on' : '') + '" data-fav-view="list" title="' + _t('favourites.view.list') + '" aria-label="' + _t('favourites.view.list') + '">≡</button>'
      + '<button type="button" class="fav-add-btn" data-fav-add title="' + _t('favourites.header.add') + '">➕ ' + _t('favourites.header.add') + '</button>'
      + '</div>'
      + '</div>'
      + '<div class="fav-header-sub"><span class="fav-hs-pin">📍</span> ' + _esc(homeName) + ' · ' + total + ' saved location' + (total === 1 ? '' : 's') + '</div>'
      + '</div>';

    // ── Toolbar ──
    html += '<div class="fav-toolbar">'
      + '<div class="fav-search-wrap">'
      + '<span class="fav-search-ico">🔍</span>'
      + '<input type="text" class="fav-search-input" id="fav-search" placeholder="' + _t('favourites.search.placeholder') + '" value="' + _escAttr(_searchFilter) + '" autocomplete="off">'
      + (_searchFilter ? '<button type="button" class="fav-search-clear" id="fav-search-clear" aria-label="Clear search">✕</button>' : '')
      + '</div>'
      + '<select class="fav-sort" id="fav-sort" aria-label="Sort order">'
      + '<option value="name-asc"' + (_sortField === 'name' && _sortDir === 'asc' ? ' selected' : '') + '>🔤 ' + _t('favourites.sort.nameAsc') + '</option>'
      + '<option value="name-desc"' + (_sortField === 'name' && _sortDir === 'desc' ? ' selected' : '') + '>🔤 ' + _t('favourites.sort.nameDesc') + '</option>'
      + '<option value="distance-asc"' + (_sortField === 'distance' && _sortDir === 'asc' ? ' selected' : '') + '>📍 ' + _t('favourites.sort.nearest') + '</option>'
      + '<option value="distance-desc"' + (_sortField === 'distance' && _sortDir === 'desc' ? ' selected' : '') + '>📍 ' + _t('favourites.sort.farthest') + '</option>'
      + '</select>'
      + '</div>';

    // ── Category chips ──
    html += '<div class="fav-chips"><div class="fav-chip-group">' + _buildCategoryChips(raw) + '</div></div>';

    // ── Body ──
    html += '<div class="fav-body">';
    if (list.length === 0) {
      html += '<div class="fav-main">' + (total === 0 ? _buildEmptyState() : _buildNoMatchState()) + '</div>';
    } else {
      html += '<div class="fav-main">';
      if (_view === 'list') {
        html += '<div class="fav-list" id="fav-list">';
        for (var li = 0; li < list.length; li++) html += _buildListRow(list[li], li);
        html += '</div>';
      } else {
        if (_activeCat === 'all') {
          var groups = {};
          for (var gi = 0; gi < list.length; gi++) { var gc = list[gi].cat; if (!groups[gc]) groups[gc] = []; groups[gc].push(list[gi]); }
          var gKeys = Object.keys(groups).sort();
          for (var gk = 0; gk < gKeys.length; gk++) {
            var grp = groups[gKeys[gk]], collapsed = _collapsedGroups[gKeys[gk]];
            html += '<div class="fav-grid-section' + (collapsed ? ' collapsed' : '') + '" data-fav-group="' + _escAttr(gKeys[gk]) + '">'
              + '<div class="fav-grid-section-head" data-fav-group-head="' + _escAttr(gKeys[gk]) + '">'
              + '<span class="fav-gsh-label"><span class="fav-gsh-ico">' + _esc(_thumbForPlace(grp[0].place)) + '</span> ' + _esc(gKeys[gk]) + '</span>'
              + '<span class="fav-gsh-count">' + grp.length + '</span>'
              + '<span class="fav-gsh-chevron">▾</span></div>'
              + '<div class="fav-grid-section-cards">';
            for (var ei = 0; ei < grp.length; ei++) html += _buildGridCard(grp[ei], ei);
            html += '</div></div>';
          }
        } else {
          html += '<div class="fav-grid" id="fav-grid">';
          for (var gdi = 0; gdi < list.length; gdi++) html += _buildGridCard(list[gdi], gdi);
          html += '</div>';
        }
      }
      html += '</div>';
      html += _buildPreviewSidebar();
    }
    html += '</div>';

    // ── Footer ──
    html += '<div class="fav-footer">'
      + '<span>' + _t('favourites.footer.showing') + ' ' + list.length + ' ' + _t('favourites.footer.of') + ' ' + total + ' ' + _t('favourites.footer.' + (total === 1 ? 'favourite' : 'favourites')) + '</span>'
      + '</div>';

    // ── Edit drawer ──
    html += _buildDrawerHtml();

    html += '</div>'; // .sheet-full-only
    html += '</div>'; // .fav-root
    return { html: html, raw: raw, list: list };
  }

  // ── Soft refresh ────────────────────────────────────────────────────────
  function _softRefresh(container, props) {
    if (!container) return;
    // Guard: if the edit drawer is open, skip re-render to preserve
    // in-progress form input. The drawer is a full innerHTML replacement
    // and would wipe unsaved user edits.
    var drawer = container.querySelector('#fav-drawer');
    if (drawer && drawer.classList.contains('open')) return;
    var result = _buildHtml(props);
    container.innerHTML = result.html;
    _bindEvents(container, props, result);
    _applyI18n(container);
    if (_pinnedId) {
      var pinnedEl = container.querySelector('[data-fav-card="' + _pinnedId + '"]');
      if (pinnedEl) { var pidx = parseInt(pinnedEl.dataset.index, 10); if (!isNaN(pidx) && result.list[pidx]) _renderPreview(container, result.list[pidx]); }
      else _pinnedId = null;
    }
  }

  // ── Event binding ───────────────────────────────────────────────────────
  function _bindEvents(slotEl, props, data) {
    // ── See All (condensed view) — enters fullscreen via CSS toggle ────
    var seeAllBtn = slotEl.querySelector('[data-fav-see-all]');
    if (seeAllBtn) {
      seeAllBtn.addEventListener('click', function () {
        try {
          var wrapper = slotEl.closest('.rail-sheet-wrapper');
          if (wrapper) wrapper.classList.add('fullscreen');
        } catch (_) {}
      });
    }

    // Search (debounced)
    var searchEl = slotEl.querySelector('#fav-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        _searchFilter = searchEl.value;
        if (_searchTimer) clearTimeout(_searchTimer);
        _searchTimer = setTimeout(function () { _softRefresh(slotEl, props); }, 220);
      });
    }
    var clearBtn = slotEl.querySelector('#fav-search-clear');
    if (clearBtn) { clearBtn.addEventListener('click', function () { _searchFilter = ''; _softRefresh(slotEl, props); }); }

    // Sort
    var sortEl = slotEl.querySelector('#fav-sort');
    if (sortEl) { sortEl.addEventListener('change', function () { var v = sortEl.value.split('-'); _sortField = v[0]; _sortDir = v[1] || 'asc'; _saveViewState(); _softRefresh(slotEl, props); }); }

    // View toggle
    var viewBtns = slotEl.querySelectorAll('[data-fav-view]');
    viewBtns.forEach(function (btn) { btn.addEventListener('click', function () { _view = btn.dataset.favView; _saveViewState(); _softRefresh(slotEl, props); }); });

    // Category chips — click + Enter/Space for keyboard
    var catChips = slotEl.querySelectorAll('[data-fav-cat]');
    catChips.forEach(function (chip) {
      var activate = function () { _activeCat = chip.dataset.favCat; _saveViewState(); _softRefresh(slotEl, props); };
      chip.addEventListener('click', activate);
      chip.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); } });
    });

    // Clear filters
    var clearFiltersBtn = slotEl.querySelector('[data-fav-clear-filters]');
    if (clearFiltersBtn) { clearFiltersBtn.addEventListener('click', function () { _activeCat = 'all'; _searchFilter = ''; _sortField = 'name'; _sortDir = 'asc'; _collapsedGroups = {}; _saveViewState(); _saveCollapse(); _softRefresh(slotEl, props); }); }

    // Add button
    var addBtns = slotEl.querySelectorAll('[data-fav-add], [data-fav-add-empty]');
    addBtns.forEach(function (btn) { btn.addEventListener('click', function () { _openAddDrawer(slotEl); }); });

    // Cards — click to select location (designingContext) or open drawer
    var cards = slotEl.querySelectorAll('[data-fav-card]');
    cards.forEach(function (card) {
      // Hover → preview
      card.addEventListener('mouseenter', function () {
        if (_pinnedId) return;
        var idx = parseInt(card.dataset.index, 10); if (isNaN(idx)) return;
        if (_previewTimer) clearTimeout(_previewTimer);
        _previewTimer = setTimeout(function () { var x = data.list[idx]; if (x && !_pinnedId) _renderPreview(slotEl, x); }, 280);
      });
      card.addEventListener('mouseleave', function () {
        if (_pinnedId) return;
        if (_previewTimer) clearTimeout(_previewTimer);
        _previewTimer = setTimeout(function () { if (!_pinnedId) _clearPreview(slotEl); }, 120);
      });
      // Click → pin OR select-location (designingContext) OR open drawer
      card.addEventListener('click', function (e) {
        if (e.target.closest('[data-fav-edit]') || e.target.closest('[data-fav-delete]') || e.target.closest('#fav-preview') || e.target.closest('.fav-pv-btn')) return;
        var idx = parseInt(card.dataset.index, 10); if (isNaN(idx)) return;
        var x = data.list[idx]; if (!x) return;
        // In Trip Designer context, select location
        if (props && props.designingContext) {
          var name = card.dataset.name || '';
          if (name && typeof window.globalSelectLocation === 'function') {
            var lat = card.dataset.lat ? parseFloat(card.dataset.lat) : NaN, lon = card.dataset.lon ? parseFloat(card.dataset.lon) : NaN;
            try { window.globalSelectLocation(name, isNaN(lat) ? null : lat, isNaN(lon) ? null : lon); } catch (_) {}
            try { if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close(); } catch (_) {}
          }
          return;
        }
        // Condensed card: enter fullscreen + pin this card's preview.
        var wrapper = slotEl.closest('.rail-sheet-wrapper');
        var isFullView = wrapper && wrapper.classList.contains('fullscreen');
        if (!isFullView) {
          if (wrapper) wrapper.classList.add('fullscreen');
          _pinnedId = card.dataset.favCard;
          _renderPreview(slotEl, x);
          return;
        }

        // Full-view card: toggle preview pin.
        if (_pinnedId === card.dataset.favCard) { _pinnedId = null; _clearPreview(slotEl); }
        else { _pinnedId = card.dataset.favCard; _renderPreview(slotEl, x); }
      });
    });

    // Edit button — open drawer
    var editBtns = slotEl.querySelectorAll('[data-fav-edit]');
    editBtns.forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation();
        var cardId = btn.dataset.favEdit; if (!cardId) return;
        var places = _readPlaces();
        for (var pi = 0; pi < places.length; pi++) { var pid = (places[pi] && (places[pi].id || places[pi]._id)) || ''; if (pid && pid === cardId) { _openEditDrawer(slotEl, places[pi]); return; } }
      });
    });

    // Delete button — confirm + RPC
    var delBtns = slotEl.querySelectorAll('[data-fav-delete]');
    delBtns.forEach(function (btn) {
      btn.addEventListener('click', function (e) { e.stopPropagation();
        var cardEl = btn.closest('[data-fav-card]'); var name = cardEl ? cardEl.dataset.name : '';
        if (!name) return;
        if (!confirm('Remove "' + name + '" from favourites?')) return;
        if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
          window.API.rpc('deleteFavoritePlace', name).then(function () {
            if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') { window.appDataStore.refresh().then(function () { _softRefresh(slotEl, props); }); }
            if (typeof window.globalShowToast === 'function') window.globalShowToast('🗑 Removed "' + name + '"', 'success');
          }).catch(function (err) { console.error('[FavouritesPanel] delete failed:', err); });
        }
      });
    });

    // Preview sidebar: Edit button
    var pvEdit = slotEl.querySelector('#fav-pv-edit');
    if (pvEdit) { pvEdit.addEventListener('click', function () {
      var panel = slotEl.querySelector('#fav-preview'); var cardId = panel ? panel.dataset.pvCardId : '';
      if (!cardId) return;
      var places = _readPlaces();
      for (var pi = 0; pi < places.length; pi++) { var pid = (places[pi] && (places[pi].id || places[pi]._id)) || ''; if (pid && pid === cardId) { _openEditDrawer(slotEl, places[pi]); return; } }
    }); }

    // Preview sidebar: Delete button
    var pvDel = slotEl.querySelector('#fav-pv-delete');
    if (pvDel) { pvDel.addEventListener('click', function () {
      var panel = slotEl.querySelector('#fav-preview'); var name = panel ? panel.dataset.pvName : '';
      if (!name) return;
      if (!confirm('Remove "' + name + '" from favourites?')) return;
      if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
        window.API.rpc('deleteFavoritePlace', name).then(function () {
          if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') { window.appDataStore.refresh().then(function () { _softRefresh(slotEl, props); }); }
          if (typeof window.globalShowToast === 'function') window.globalShowToast('🗑 Removed "' + name + '"', 'success');
        }).catch(function (err) { console.error('[FavouritesPanel] delete failed:', err); });
      }
    }); }

    // Grid section collapse
    var sectionHeads = slotEl.querySelectorAll('[data-fav-group-head]');
    sectionHeads.forEach(function (head) {
      head.addEventListener('click', function () { var section = head.closest('.fav-grid-section'); if (!section) return; section.classList.toggle('collapsed'); _collapsedGroups[head.dataset.favGroupHead] = section.classList.contains('collapsed'); _saveCollapse(); });
    });

    // Back to designer
    var backBtn = slotEl.querySelector('#fav-back-to-td');
    if (backBtn) { backBtn.addEventListener('click', function () {
      try { if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close(); if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing'); } catch (_) {}
    }); }

    // ── Drawer wiring ──────────────────────────────────────────────────
    var drawer = slotEl.querySelector('#fav-drawer');
    function closeDrawer() { if (drawer) { drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); _softRefresh(slotEl, props); } }

    // Close buttons
    [].slice.call(slotEl.querySelectorAll('[data-fav-drawer-close]')).forEach(function (b) { b.addEventListener('click', closeDrawer); });

    // Save button
    [].slice.call(slotEl.querySelectorAll('[data-fav-save]')).forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!drawer) return;
        var isAdd = drawer.querySelector('#fav-drawer-title') && drawer.querySelector('#fav-drawer-title').textContent === 'Add location';
        var nameInput = drawer.querySelector('#fav-d-input-name');
        var name = nameInput ? nameInput.value.trim() : ''; if (!name) { if (nameInput) nameInput.focus(); return; }
        var regionInput = drawer.querySelector('#fav-d-input-region'); var latInput = drawer.querySelector('#fav-d-input-lat');
        var lonInput = drawer.querySelector('#fav-d-input-lon'); var wikiInput = drawer.querySelector('#fav-d-input-wiki');
        var tagsInput = drawer.querySelector('#fav-d-input-tags'); var notesInput = drawer.querySelector('#fav-d-input-notes');
        var lat = latInput && lonInput && latInput.value.trim() ? parseFloat(latInput.value.trim()) : null;
        var lon = lonInput && lonInput.value.trim() ? parseFloat(lonInput.value.trim()) : null;
        var payload = { name: name };
        if (regionInput && regionInput.value.trim()) payload.region = regionInput.value.trim();
        if (lat != null && !isNaN(lat)) payload.lat = lat; if (lon != null && !isNaN(lon)) payload.lon = lon;
        if (wikiInput && wikiInput.value.trim()) payload.wiki = wikiInput.value.trim();
        if (tagsInput) payload.tags = tagsInput.value.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
        if (notesInput && notesInput.value.trim()) payload.notes = notesInput.value.trim();

        var done = function () {
          if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') {
            window.appDataStore.refresh().then(function () { _softRefresh(slotEl, props); });
          }
        };
        if (isAdd) {
          if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
            window.API.rpc('addFavoritePlaceEnriched', payload).then(function () { done(); if (typeof window.globalShowToast === 'function') window.globalShowToast('⭐ Added "' + name + '"', 'success'); })
              .catch(function (err) { console.error('[FavouritesPanel] add failed:', err); });
          }
        } else {
          var editName = drawer.querySelector('#fav-d-name') ? drawer.querySelector('#fav-d-name').textContent : name;
          if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
            window.API.rpc('updateFavoritePlace', editName, payload).then(function () { done(); if (typeof window.globalShowToast === 'function') window.globalShowToast('💾 Saved "' + name + '"', 'success'); })
              .catch(function (err) { console.error('[FavouritesPanel] update failed:', err); });
          }
        }
        closeDrawer();
      });
    });

    // Delete from drawer
    var delBtn = slotEl.querySelector('#fav-d-delete');
    if (delBtn) { delBtn.addEventListener('click', function () {
      if (!drawer) return; var nameInput = drawer.querySelector('#fav-d-input-name'); var name = nameInput ? nameInput.value.trim() : ''; if (!name) return;
      if (!confirm('Remove "' + name + '" permanently?')) return;
      if (typeof window.API !== 'undefined' && typeof window.API.rpc === 'function') {
        window.API.rpc('deleteFavoritePlace', name).then(function () {
          if (typeof window.appDataStore !== 'undefined' && typeof window.appDataStore.refresh === 'function') { window.appDataStore.refresh().then(function () { _softRefresh(slotEl, props); }); }
          if (typeof window.globalShowToast === 'function') window.globalShowToast('🗑 Removed "' + name + '"', 'success');
        }).catch(function (err) { console.error('[FavouritesPanel] delete from drawer failed:', err); });
      }
      closeDrawer();
    }); }

    // Tags input live preview
    var drawerTagsInput = slotEl.querySelector('#fav-d-input-tags'); var drawerTagsPreview = slotEl.querySelector('#fav-d-tags');
    if (drawerTagsInput && drawerTagsPreview) { drawerTagsInput.addEventListener('input', function () { drawerTagsPreview.innerHTML = drawerTagsInput.value.split(',').map(function (t) { return '<span class="fav-d-tag">' + _esc(t.trim()) + '</span>'; }).join(''); }); }

    // Escape to close drawer
    document.addEventListener('keydown', function (e) { if (e.key !== 'Escape' || !drawer || !drawer.classList.contains('open')) return; e.stopPropagation(); closeDrawer(); }, true);
  }

  // ── Mount / Unmount ─────────────────────────────────────────────────────
  var _cssInjected = false;
  function _injectCss() {
    if (_cssInjected) return; if (typeof document === 'undefined') return; _cssInjected = true;
    var style = document.createElement('style'); style.id = 'fav-panel-styles';
    style.textContent = [
      '.fav-root{display:flex;flex-direction:column;height:100%;font-family:"Inter",-apple-system,BlinkMacSystemFont,sans-serif;-webkit-font-smoothing:antialiased;color:var(--text-primary,#f8fafc);position:relative;overflow:hidden}',
      '.fav-td-banner{background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 16px 8px;border-radius:8px}',
      '.fav-td-banner button{background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit}',
      '.fav-header{padding:16px 20px 10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,.08));flex-shrink:0}',
      '.fav-header-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:4px}',
      '.fav-header-title{font-family:"Outfit",sans-serif;font-weight:850;font-size:18px;letter-spacing:-.2px;display:flex;align-items:center;gap:8px}',
      '.fav-header-ico{font-size:22px}',
      '.fav-header-actions{display:flex;gap:6px;align-items:center}',
      '.fav-view-btn{width:32px;height:32px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);color:var(--text-secondary,#94a3b8);cursor:pointer;font-size:15px;display:flex;align-items:center;justify-content:center;transition:all .15s ease;padding:0;line-height:1}',
      '.fav-view-btn:hover{background:rgba(255,255,255,.08);color:var(--text-primary,#f8fafc)}',
      '.fav-view-btn.on{background:rgba(6,182,212,.15);border-color:rgba(6,182,212,.35);color:var(--accent,#06b6d4)}',
      '.fav-add-btn{display:inline-flex;align-items:center;gap:4px;padding:7px 14px;border-radius:10px;background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;font-size:11px;font-weight:800;cursor:pointer;border:none;box-shadow:0 4px 14px rgba(16,185,129,.3);transition:all .15s ease;font-family:inherit}',
      '.fav-add-btn:hover{filter:brightness(1.08);transform:translateY(-1px)}',
      '.fav-header-sub{font-size:12px;color:var(--text-secondary,#94a3b8)}',
      '.fav-toolbar{display:flex;gap:8px;padding:10px 20px;align-items:center;flex-shrink:0}',
      '.fav-search-wrap{flex:1;display:flex;align-items:center;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:0 10px;transition:border-color .15s}',
      '.fav-search-wrap:focus-within{border-color:var(--accent,#06b6d4)}',
      '.fav-search-ico{font-size:14px;opacity:.5;flex-shrink:0}',
      '.fav-search-input{flex:1;background:none;border:none;padding:9px 8px;color:var(--text-primary,#f8fafc);font-size:12px;font-family:inherit;outline:none}',
      '.fav-search-input::placeholder{color:var(--text-tertiary,#64748b)}',
      '.fav-search-clear{background:none;border:none;color:var(--text-tertiary,#64748b);cursor:pointer;font-size:14px;padding:0 4px;line-height:1}',
      '.fav-sort{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);border-radius:10px;color:var(--text-secondary,#94a3b8);padding:9px 10px;font-size:11px;font-family:inherit;cursor:pointer;outline:none}',
      '.fav-chips{padding:0 20px 12px;flex-shrink:0}',
      '.fav-chip-group{display:flex;gap:6px;flex-wrap:wrap}',
      '.fav-chip{display:inline-flex;align-items:center;gap:4px;padding:4px 11px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);color:var(--text-secondary,#94a3b8);transition:all .15s ease;user-select:none}',
      '.fav-chip:hover{border-color:rgba(255,255,255,.20);color:var(--text-primary,#f8fafc)}',
      '.fav-chip.on{background:var(--accent,#06b6d4);color:#04121a;border-color:var(--accent,#06b6d4);font-weight:800}',
      '.fav-chip em{font-style:normal;opacity:.6;font-weight:600;font-size:9.5px}',
      '.fav-body{display:flex;flex:1;min-height:0;overflow:hidden}',
      '.fav-main{flex:1;overflow-y:auto;overflow-x:hidden;padding:0 20px 12px}',
      '.fav-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}',
      '.fav-grid-section{margin-bottom:16px}',
      '.fav-grid-section-head{display:flex;align-items:center;gap:8px;padding:6px 0 8px;cursor:pointer;user-select:none}',
      '.fav-grid-section-head:hover .fav-gsh-label{color:var(--text-primary,#f8fafc)}',
      '.fav-gsh-label{font-family:"Outfit",sans-serif;font-weight:800;font-size:11px;letter-spacing:.6px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);display:flex;align-items:center;gap:6px}',
      '.fav-gsh-ico{font-size:14px}.fav-gsh-count{font-size:10px;color:var(--text-tertiary,#64748b);background:rgba(255,255,255,.04);padding:2px 7px;border-radius:999px;font-weight:700}',
      '.fav-gsh-chevron{font-size:9px;opacity:.35;transition:transform .2s;margin-left:auto}',
      '.fav-grid-section.collapsed .fav-gsh-chevron{transform:rotate(-90deg)}',
      '.fav-grid-section.collapsed .fav-grid-section-cards{display:none}',
      '.fav-grid-section-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}',
      '@media(max-width:900px){.fav-grid,.fav-grid-section-cards{grid-template-columns:repeat(2,1fr)}}',
      '@media(max-width:600px){.fav-grid,.fav-grid-section-cards{grid-template-columns:1fr}}',
      '.fav-card{background:var(--glass-strong,rgba(7,10,19,.75));border:1px solid var(--border-mockup,rgba(255,255,255,.08));border-radius:var(--radius-lg,16px);overflow:hidden;cursor:pointer;transition:all .2s cubic-bezier(.25,.8,.25,1);position:relative}',
      '.fav-card:hover{transform:translateY(-2px);border-color:rgba(255,255,255,.20);box-shadow:0 12px 30px rgba(6,182,212,.10)}',
      '.fav-card-hero{height:110px;display:flex;align-items:center;justify-content:center;position:relative}',
      '.fav-card-badge{position:absolute;top:8px;right:8px;padding:2px 8px;border-radius:6px;font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:#fff}',
      '.fav-card-emoji{font-size:40px;line-height:1}',
      '.fav-card-body{padding:12px;display:flex;flex-direction:column;gap:3px}',
      '.fav-card-name{font-family:"Outfit",sans-serif;font-weight:800;font-size:13px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fav-card-loc{font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fav-card-dist{display:flex;align-items:baseline;gap:3px;margin-top:4px}',
      '.fav-dist-num{font-family:"Outfit",sans-serif;font-weight:850;font-size:16px;color:var(--text-primary,#f8fafc)}',
      '.fav-dist-unit{font-size:9px;color:var(--text-tertiary,#64748b);font-weight:700;text-transform:uppercase}',
      '.fav-card-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}',
      '.fav-tag{display:inline-flex;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);padding:1px 7px;border-radius:999px;font-size:9px;color:var(--text-secondary,#94a3b8)}',
      '.fav-card-meta{margin-top:2px}.fav-wiki-link{font-size:10px;font-weight:700;color:var(--text-secondary,#94a3b8);text-decoration:none}',
      '.fav-wiki-link:hover{color:var(--text-primary,#f8fafc)}',
      '.fav-card-actions{position:absolute;top:8px;left:8px;display:flex;gap:4px;opacity:0;transition:opacity .15s}',
      '.fav-card:hover .fav-card-actions{opacity:1}',
      '.fav-act-btn{width:26px;height:26px;border-radius:6px;background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.10);color:#fff;cursor:pointer;font-size:11px;display:inline-flex;align-items:center;justify-content:center;padding:0;backdrop-filter:blur(4px)}',
      '.fav-act-btn:hover{background:rgba(255,255,255,.15);border-color:rgba(255,255,255,.25)}',
      '.fav-act-btn.danger:hover{background:rgba(239,68,68,.20);border-color:rgba(239,68,68,.35);color:#f87171}',
      '.fav-list{display:flex;flex-direction:column;gap:4px}',
      '.fav-row{display:flex;align-items:center;gap:12px;padding:10px 12px;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.04);border-radius:10px;cursor:pointer;transition:all .15s ease}',
      '.fav-row:hover{background:rgba(255,255,255,.05);border-color:rgba(255,255,255,.10)}',
      '.fav-row-emoji{width:36px;height:36px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0}',
      '.fav-row-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
      '.fav-row-name{font-weight:800;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fav-row-loc{font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.fav-row-cat{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;flex-shrink:0}',
      '.fav-row-dist{font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);flex-shrink:0}',
      '.fav-preview{width:240px;flex-shrink:0;border-left:1px solid var(--border-mockup,rgba(255,255,255,.08));background:rgba(15,23,42,.3);display:flex;flex-direction:column;padding:16px;overflow-y:auto;opacity:.5;transition:opacity .2s ease}',
      '.fav-preview.fav-preview-active{opacity:1}',
      '.fav-preview-placeholder{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;flex:1;text-align:center;padding:20px}',
      '.fav-pv-empty-ico{font-size:36px;opacity:.4}.fav-pv-empty-text{font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5}',
      '.fav-pv-hero{height:100px;border-radius:12px;display:flex;align-items:center;justify-content:center;position:relative;margin-bottom:12px}',
      '.fav-pv-emoji{font-size:42px;line-height:1}',
      '.fav-pv-cat{position:absolute;top:8px;right:8px;padding:2px 8px;border-radius:6px;font-size:9px;font-weight:800;color:#fff}',
      '.fav-pv-name{font-family:"Outfit",sans-serif;font-weight:850;font-size:16px;margin-bottom:4px}',
      '.fav-pv-loc{font-size:11px;color:var(--text-secondary,#94a3b8);margin-bottom:10px}',
      '.fav-pv-dist-wrap{display:flex;align-items:baseline;gap:4px;margin-bottom:12px}',
      '.fav-pv-dist{font-family:"Outfit",sans-serif;font-weight:850;font-size:22px;color:var(--accent,#06b6d4)}',
      '.fav-pv-dist-from{font-size:10px;color:var(--text-tertiary,#64748b)}',
      '.fav-pv-tags{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:16px}',
      '.fav-pv-tag{font-size:9.5px}',
      '.fav-pv-actions{display:flex;flex-direction:column;gap:6px;margin-top:auto}',
      '.fav-pv-btn{width:100%;padding:9px 12px;border-radius:10px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit;border:1px solid rgba(255,255,255,.10);background:rgba(255,255,255,.04);color:var(--text-secondary,#94a3b8);transition:all .15s ease;text-align:center}',
      '.fav-pv-btn:hover{background:rgba(255,255,255,.08);color:var(--text-primary,#f8fafc)}',
      '.fav-pv-btn-primary{background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;border-color:rgba(16,185,129,.3)}',
      '.fav-pv-btn-primary:hover{filter:brightness(1.08)}',
      '.fav-pv-btn-danger{color:#f87171;border-color:rgba(239,68,68,.20);background:rgba(239,68,68,.06)}',
      '.fav-pv-btn-danger:hover{background:rgba(239,68,68,.14);border-color:rgba(239,68,68,.35)}',
      '@media(max-width:800px){.fav-preview{display:none}}',
      '.fav-empty{display:flex;flex-direction:column;align-items:center;text-align:center;padding:48px 20px}',
      '.fav-empty-hero{width:100px;height:100px;border-radius:24px;background:linear-gradient(135deg,rgba(6,182,212,.12) 0%,rgba(16,185,129,.06) 100%);display:flex;align-items:center;justify-content:center;margin-bottom:16px}',
      '.fav-empty-hero-sm{width:72px;height:72px;border-radius:18px}',
      '.fav-empty-ico{font-size:40px;animation:fav-float 3s ease-in-out infinite}',
      '@keyframes fav-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}',
      '@media(prefers-reduced-motion:reduce){.fav-empty-ico{animation:none}}',
      '.fav-empty-title{font-family:"Outfit",sans-serif;font-weight:850;font-size:16px;margin-bottom:6px}',
      '.fav-empty-sub{font-size:12px;color:var(--text-secondary,#94a3b8);line-height:1.5;max-width:320px;margin-bottom:20px}',
      '.fav-empty-cta{display:inline-flex;align-items:center;gap:6px;padding:10px 20px;border-radius:10px;background:linear-gradient(135deg,#06b6d4 0%,#0891b2 100%);color:#fff;font-size:12px;font-weight:800;cursor:pointer;border:none;box-shadow:0 4px 14px rgba(6,182,212,.3);transition:all .15s ease;font-family:inherit}',
      '.fav-empty-cta:hover{filter:brightness(1.08);transform:translateY(-1px)}',
      '.fav-empty-cta-sm{padding:6px 14px;font-size:11px}',
      '.fav-footer{display:flex;align-items:center;justify-content:space-between;padding:8px 20px;border-top:1px solid var(--border-mockup,rgba(255,255,255,.08));font-size:10.5px;color:var(--text-tertiary,#64748b);flex-shrink:0}',
      // Drawer styles (preserved from original)
      '.fav-drawer{position:absolute;inset:0;z-index:20;display:flex;justify-content:flex-end;pointer-events:none;visibility:hidden}',
      '.fav-drawer.open{pointer-events:auto;visibility:visible}',
      '.fav-drawer::before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.45);opacity:0;transition:opacity .2s ease}',
      '.fav-drawer.open::before{opacity:1}',
      '.fav-drawer-panel{position:relative;width:420px;max-width:92%;height:100%;background:var(--bg-mid,#111a2e);border-left:1px solid var(--border-strong,rgba(255,255,255,.12));box-shadow:-8px 0 32px rgba(0,0,0,.45);transform:translateX(100%);transition:transform .25s cubic-bezier(.22,.61,.36,1);display:flex;flex-direction:column}',
      '.fav-drawer.open .fav-drawer-panel{transform:translateX(0)}',
      '.fav-drawer-head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,.08))}',
      '.fav-drawer-back{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);color:var(--text-secondary,#94a3b8);width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:16px}',
      '.fav-drawer-title{flex:1;font-family:"Outfit",sans-serif;font-weight:800;font-size:15px;color:var(--text-primary,#f8fafc)}',
      '.fav-drawer-x{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);color:var(--text-secondary,#94a3b8);width:28px;height:28px;border-radius:8px;cursor:pointer}',
      '.fav-drawer-body{flex:1;overflow-y:auto;padding:18px 16px}',
      '.fav-drawer-foot{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid rgba(255,255,255,.08)}',
      '.fav-d-hero{display:flex;gap:14px;align-items:center;margin-bottom:18px}',
      '.fav-d-hero-ico{width:56px;height:56px;border-radius:14px;background:rgba(255,255,255,.05);display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0}',
      '.fav-d-hero-name{font-family:"Outfit",sans-serif;font-weight:850;font-size:17px;color:var(--text-primary,#f8fafc)}',
      '.fav-d-hero-loc{font-size:12px;color:var(--text-secondary,#94a3b8);margin-top:3px}',
      '.fav-d-block{margin-bottom:16px}',
      '.fav-d-block-h{font-size:9.5px;text-transform:uppercase;letter-spacing:.6px;color:var(--text-tertiary,#64748b);font-weight:700;margin-bottom:6px}',
      '.fav-d-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px 16px;margin-bottom:18px}',
      '.fav-d-field{display:flex;flex-direction:column;gap:3px}',
      '.fav-d-field .k{font-size:9.5px;text-transform:uppercase;letter-spacing:.6px;color:var(--text-tertiary,#64748b);font-weight:700}',
      '.fav-d-input{width:100%;background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:10px 12px;color:var(--text-primary,#f8fafc);font-family:inherit;font-size:13px;outline:none}',
      '.fav-d-input:focus{border-color:rgba(6,182,212,.5)}',
      '.fav-d-tags{display:flex;gap:5px;flex-wrap:wrap}',
      '.fav-d-tag{font-size:10px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);color:var(--text-secondary,#94a3b8);padding:3px 8px;border-radius:6px}',
      '.fav-d-notes-input{resize:vertical;min-height:64px;line-height:1.5}',
      '.btn{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.10);color:var(--text-secondary,#94a3b8);padding:8px 16px;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;font-family:inherit}',
      '.btn:hover{color:var(--text-primary,#f8fafc)}',
      '.btn.primary{background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff;border-color:rgba(16,185,129,.3)}',
      '.btn.danger{color:#f87171;border-color:rgba(239,68,68,.20)}',
      '.btn.danger:hover{background:rgba(239,68,68,.10)}',
      /* ── Condensed view (rail / inspector sidebar) ── */
      '.fav-condensed-head { padding: 14px 16px 8px; flex-shrink: 0; }',
      '.fav-condensed-title { font-family: "Outfit", sans-serif; font-weight: 850; font-size: 16px; display: flex; align-items: center; gap: 8px; }',
      '.fav-condensed-ico { font-size: 20px; }',
      '.fav-condensed-sub { font-size: 11px; color: var(--text-secondary, #94a3b8); margin-top: 3px; }',
      '.fav-condensed-list { flex: 1; display: flex; flex-direction: column; gap: 2px; padding: 0 16px; overflow-y: auto; }',
      '.fav-condensed-card { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; cursor: pointer; transition: all 0.15s ease; border: 1px solid transparent; }',
      '.fav-condensed-card:hover { background: rgba(255,255,255,0.04); border-color: rgba(255,255,255,0.06); }',
      '.fav-cc-thumb { width: 38px; height: 38px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 18px; flex-shrink: 0; }',
      '.fav-cc-body { flex: 1; min-width: 0; }',
      '.fav-cc-name { font-weight: 700; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.fav-cc-meta { font-size: 10px; color: var(--text-secondary, #94a3b8); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.fav-cc-cat { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; flex-shrink: 0; }',
      '.fav-cc-dist { font-size: 10px; color: var(--text-tertiary, #64748b); flex-shrink: 0; }',
      '.fav-cc-dist-na { font-style: italic; }',
      '.fav-condensed-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 24px 0; color: var(--text-tertiary, #64748b); font-size: 11px; }',
      '.fav-condensed-empty-ico { font-size: 28px; opacity: 0.5; }',
      '.fav-condensed-foot { padding: 12px 16px 16px; flex-shrink: 0; }',
      '.fav-see-all-btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; padding: 12px; border: 1px solid rgba(245,158,11,0.3); border-radius: var(--radius-sm, 8px); background: rgba(245,158,11,0.08); color: var(--warning, #f59e0b); font-size: 13px; font-weight: 700; cursor: pointer; transition: all 0.15s ease; }',
      '.fav-see-all-btn:hover { background: rgba(245,158,11,0.14); border-color: rgba(245,158,11,0.5); }',
      '.fav-see-all-label { font-family: "Outfit", sans-serif; font-weight: 800; }',
      '.fav-see-all-arrow { font-size: 16px; transition: transform 0.15s ease; }',
      '.fav-see-all-btn:hover .fav-see-all-arrow { transform: translateX(3px); }',
      '.hidden{display:none!important}'
    ].join('\n');
    document.head.appendChild(style);
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    _injectCss();
    _pinnedId = null;
    var result = _buildHtml(props);
    slotEl.innerHTML = result.html;
    _bindEvents(slotEl, props, result);
    _applyI18n(slotEl);

    // Subscribe to data store for live updates
    try {
      var store = window.appDataStore;
      if (store && typeof store.subscribe === 'function') {
        _favUnsubscribe = store.subscribe(function () {
          if (window.globalRightInspector && window.globalRightInspector.activePanelId === FAVOURITES_PANEL_ID) {
            if (_favUnsubscribe) { try { _favUnsubscribe(); } catch (_) {} _favUnsubscribe = null; }
            mount(slotEl, props);
          }
        });
      }
    } catch (_) {}
  }

  function unmount() {
    _pinnedId = null;
    if (_previewTimer) { clearTimeout(_previewTimer); _previewTimer = null; }
    if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null; }
    if (_favUnsubscribe) { try { _favUnsubscribe(); } catch (_) {} _favUnsubscribe = null; }
  }

  var FavouritesPanel = {
    mount: mount,
    unmount: unmount,
    refresh: function () { /* CSS handles fullscreen toggle */ },
    getContent: function (props) { return _buildHtml(props).html; }
  };

  if (typeof window !== 'undefined') {
    window.FavouritesPanel = FavouritesPanel;
  }
})();
