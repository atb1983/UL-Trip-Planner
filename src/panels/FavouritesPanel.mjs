/**
 * FavouritesPanel — Complete mockup-aligned rewrite.
 * =====================================================
 * Matches proposal/favourites_panel_mockup.html EXACTLY.
 *
 * Key mockup measurements:
 *   - fav-title: Outfit 800, 26px, -0.2px letter-spacing
 *   - fav-sub: 12px, text-secondary
 *   - Hero icon: 50×50px, border-radius 14px, font-size 24px, grid place-items
 *   - Hero banner (inline): padding 12px 16px
 *   - Search input: padding 10px 12px 10px 34px, min-width 180px
 *   - Sort select: height 36px, padding 0 12px
 *   - View chips: height 32px, active has box-shadow: inset 0 0 0 1px
 *   - Cat chips: padding 6px 12px, border-radius 999px
 *   - Buttons: height 44px, font-size 12px, font-weight 800
 *   - Card images: height 140px
 *   - Card badges: top 10px, padding 4px 10px
 *   - Card body: padding 14px
 *   - Card footer: padding 10px 14px, border-top
 *   - Fields: margin-bottom 14px, padding 10px 12px
 *   - Field labels: 9px, 800, uppercase, 0.6px letter-spacing
 *
 * Architecture: sheet-condensed / sheet-full-only dual-pane + panel-open-full-btn.
 * Registered as window.FavouritesPanel = { mount, unmount, refresh }.
 * NO `import` / `export` — GAS include-pipeline.
 */

(function () {
  'use strict';

  var PANEL_ID = 'favourites-v2';

  // ── Category config ─────────────────────────────────────────────────
  var CAT_HERO = {
    'Peak':      'linear-gradient(135deg, rgba(139,92,246,0.25) 0%, rgba(59,130,246,0.10) 100%)',
    'Lake':      'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(16,185,129,0.10) 100%)',
    'Camp':      'linear-gradient(135deg, rgba(16,185,129,0.25) 0%, rgba(5,150,105,0.10) 100%)',
    'Trail':     'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(251,191,36,0.10) 100%)',
    'Beach':     'linear-gradient(135deg, rgba(6,182,212,0.25) 0%, rgba(99,102,241,0.10) 100%)',
    'Viewpoint': 'linear-gradient(135deg, rgba(99,102,241,0.25) 0%, rgba(139,92,246,0.10) 100%)',
    'Desert':    'linear-gradient(135deg, rgba(245,158,11,0.25) 0%, rgba(239,68,68,0.10) 100%)',
    'Other':     'linear-gradient(135deg, rgba(100,116,139,0.25) 0%, rgba(148,163,184,0.10) 100%)'
  };

  var CAT_EMOJI = {
    'Peak': '⛰️', 'Lake': '🌊', 'Camp': '⛺', 'Trail': '🥾',
    'Beach': '🏖️', 'Viewpoint': '🔭', 'Desert': '🏜️', 'Other': '📍'
  };

  var ALL_CATS = ['All', 'Peak', 'Lake', 'Camp', 'Trail', 'Beach', 'Viewpoint', 'Desert', 'Other'];

  // ── Helpers ─────────────────────────────────────────────────────────
  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
  }

  function _escUrl(s) {
    return String(s || '').replace(/'/g, '\\\'').replace(/\\/g, '\\\\');
  }

  function _countCategories(places) {
    var cs = {};
    for (var i = 0; i < places.length; i++) {
      cs[places[i].category || 'Other'] = 1;
    }
    return Object.keys(cs).length;
  }

  function _haversine(lat1, lon1, lat2, lon2) {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c);
  }

  function _readHomeLocation() {
    var home = { name: 'Ciudad Real, ES', lat: 38.9839, lon: -3.9306 };
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_home_location');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.lat != null) home = parsed;
      }
    } catch (_) {}
    return home;
  }

  // ── View mode persistence ──────────────────────────────────────────
  function _getViewMode() {
    try { return window.localStorage.getItem('td_fav_view_mode') || 'grid'; } catch (_) { return 'grid'; }
  }
  function _setViewMode(mode) {
    try { window.localStorage.setItem('td_fav_view_mode', mode); } catch (_) {}
  }

  // ── Sort persistence ────────────────────────────────────────────────
  function _getSortOrder() {
    try { return window.localStorage.getItem('td_fav_sort_order') || 'az'; } catch (_) { return 'az'; }
  }
  function _setSortOrder(order) {
    try { window.localStorage.setItem('td_fav_sort_order', order); } catch (_) {}
  }

  // ── Data layer (MongoDB-first + localStorage fallback) ──────────────
  var _allPlaces = null;
  var _fetchInProgress = false;

  function _loadFromLocal() {
    var places = [];
    try {
      var raw = window.localStorage && window.localStorage.getItem('td_favourite_places');
      if (raw) places = JSON.parse(raw);
    } catch (_) {}
    return Array.isArray(places) ? places : [];
  }

  function _saveLocal(places) {
    try { window.localStorage.setItem('td_favourite_places', JSON.stringify(places)); } catch (_) {}
  }

  function _loadPlaces(callback) {
    if (_allPlaces !== null) {
      if (callback) callback(_allPlaces);
      return;
    }
    if (window.API && typeof window.API.rpc === 'function') {
      _fetchInProgress = true;
      window.API.rpc('getFavouritePlaces').then(function (members) {
        _fetchInProgress = false;
        if (members && Array.isArray(members) && members.length > 0) {
          _allPlaces = members;
          _saveLocal(members);
        } else {
          _allPlaces = _loadFromLocal();
        }
        if (callback) callback(_allPlaces);
      }).catch(function () {
        _fetchInProgress = false;
        _allPlaces = _loadFromLocal();
        if (callback) callback(_allPlaces);
      });
    } else {
      _allPlaces = _loadFromLocal();
      if (callback) callback(_allPlaces);
    }
  }

  function _refreshPlaces(callback) {
    _allPlaces = null;
    _loadPlaces(callback);
  }

  function _deletePlacesBatch(ids, callback) {
    if (!ids || !ids.length) { if (callback) callback(true); return; }
    var places = _allPlaces || _loadFromLocal();
    var idMap = {};
    for (var di = 0; di < ids.length; di++) { idMap[ids[di]] = true; }
    _allPlaces = places.filter(function (p) { return !idMap[p.id]; });
    _saveLocal(_allPlaces);
    _selectedIds = {};
    if (window.API && typeof window.API.rpc === 'function') {
      var chain = Promise.resolve();
      for (var bi = 0; bi < ids.length; bi++) {
        chain = chain.then(function (id) {
          return function () { return window.API.rpc('deleteFavouritePlace', id).catch(function () {}); };
        }(ids[bi]));
      }
      chain.then(function () {
        if (typeof globalShowToast === 'function') globalShowToast('\ud83d\uddd1\ufe0f ' + ids.length + ' location' + (ids.length > 1 ? 's' : '') + ' deleted.', 'info');
        if (callback) callback(true);
      }).catch(function () {
        if (typeof globalShowToast === 'function') globalShowToast('\u26a0\ufe0f Some deletes not synced to cloud.', 'warning');
        if (callback) callback(false);
      });
    } else {
      if (typeof globalShowToast === 'function') globalShowToast('\ud83d\uddd1\ufe0f ' + ids.length + ' location' + (ids.length > 1 ? 's' : '') + ' deleted.', 'info');
      if (callback) callback(true);
    }
  }

  function _savePlace(placeObj, callback) {
    if (!placeObj.id) placeObj.id = 'fav-' + Date.now();
    var places = _allPlaces || _loadFromLocal();
    var idx = -1;
    for (var i = 0; i < places.length; i++) {
      if (places[i].id === placeObj.id) { idx = i; break; }
    }
    if (idx !== -1) {
      places[idx] = placeObj;
    } else {
      places.unshift(placeObj);
    }
    _allPlaces = places;
    _saveLocal(places);
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('saveFavouritePlace', placeObj).then(function () {
        if (callback) callback(true);
      }).catch(function () {
        if (typeof globalShowToast === 'function') globalShowToast('\u26a0\ufe0f Save not synced to cloud \u2014 saved locally.', 'warning');
        if (callback) callback(false);
      });
    } else {
      if (callback) callback(true);
    }
  }

  function _deletePlace(placeId, callback) {
    var places = _allPlaces || _loadFromLocal();
    _allPlaces = places.filter(function (p) { return p.id !== placeId; });
    _saveLocal(_allPlaces);
    if (window.API && typeof window.API.rpc === 'function') {
      window.API.rpc('deleteFavouritePlace', placeId).then(function () {
        if (callback) callback(true);
      }).catch(function () {
        if (typeof globalShowToast === 'function') globalShowToast('\u26a0\ufe0f Delete not synced to cloud.', 'warning');
        if (callback) callback(false);
      });
    } else {
      if (callback) callback(true);
    }
  }

  function _enrichPlaces(places) {
    var home = _readHomeLocation();
    for (var i = 0; i < places.length; i++) {
      var p = places[i];
      if (!p.category) p.category = 'Other';
      if (home.lat != null && home.lon != null && p.lat != null && p.lon != null) {
        p.dist = _haversine(home.lat, home.lon, p.lat, p.lon);
      }
    }
    return places;
  }

  function _sortPlaces(places, order) {
    order = order || _getSortOrder();
    var sorted = places.slice();
    if (order === 'az') {
      sorted.sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    } else if (order === 'nearby') {
      sorted.sort(function (a, b) { return (a.dist || 99999) - (b.dist || 99999); });
    } else if (order === 'recent') {
      sorted.sort(function (a, b) {
        var ta = parseInt((a.id || '').replace('fav-', ''), 10) || 0;
        var tb = parseInt((b.id || '').replace('fav-', ''), 10) || 0;
        return tb - ta;
      });
    }
    return sorted;
  }

  // ── CSS Injection (EXACT mockup CSS) ─────────────────────────────────
  var _cssInjected = false;
  function _injectCss() {
    if (_cssInjected) return;
    _cssInjected = true;
    var s = document.createElement('style');
    s.id = 'fav-v2-css';

    // ── Mockup variables ───────────────────────────────────────────────
    var css =
        '.fav-v2-root{font-family:\'Inter\',-apple-system,BlinkMacSystemFont,sans-serif;-webkit-font-smoothing:antialiased}' +
        '.fav-v2-condensed{padding:0}' +
        '.fav-v2-condensed-header{padding:18px 20px 10px}' +
        '.fav-v2-condensed-title{font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif}' +
        '.fav-v2-condensed-sub{font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px}' +
        '.fav-v2-mini-stats{display:flex;gap:8px;padding:0 20px 12px}' +
        '.fav-v2-mini-stat{flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center}' +
        '.fav-v2-mini-stat .v{font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif}' +
        '.fav-v2-mini-stat .l{font-size:10px;color:var(--text-secondary,#94a3b8)}' +
        '.fav-v2-featured{padding:0 20px 10px}' +
        '.fav-v2-featured-title{font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px}' +
        '.fav-v2-featured-item{display:flex;align-items:center;gap:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;margin-bottom:8px}' +
        '.fav-v2-featured-item:last-child{margin-bottom:0}' +
        '.fav-v2-featured-item:hover{background:rgba(255,255,255,0.06);border-color:rgba(6,182,212,0.25)}' +
        // ── Full view (fav-main from mockup) ────────────────────────────
        '.fav-v2-full{padding:24px}' +
        // Header: matches .fav-header
        '.fav-v2-header{display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:18px;gap:16px;flex-wrap:wrap}' +
        '.fav-v2-header-actions{display:flex;align-items:stretch;gap:10px;flex-wrap:wrap;flex:1;min-width:260px}' +
        // Hero banner: matches .hero-banner with inline override of padding to 12px 16px
        '.fav-v2-hero{background:linear-gradient(135deg,rgba(6,182,212,0.08),rgba(16,185,129,0.05));border:1px solid rgba(6,182,212,0.18);border-radius:var(--radius-lg,12px);padding:12px 16px;display:flex;align-items:center;gap:16px;flex:1;min-width:260px}' +
        '.fav-v2-hero-ico{width:50px;height:50px;border-radius:14px;background:linear-gradient(135deg,rgba(6,182,212,0.20),rgba(16,185,129,0.12));display:grid;place-items:center;font-size:24px;flex-shrink:0;box-shadow:0 0 24px rgba(6,182,212,0.15)}' +
        '.fav-v2-hero-body{flex:1;min-width:0}' +
        '.fav-v2-hero-title{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:16px;margin-bottom:6px;color:var(--text-primary,#f8fafc)}' +
        '.fav-v2-hero-stats{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--text-secondary,#94a3b8)}' +
        '.fav-v2-hero-home{font-size:11px;color:var(--text-tertiary,#64748b);text-align:right;flex-shrink:0;line-height:1.5;border-left:1px solid rgba(255,255,255,0.06);padding-left:14px}' +
        // Toolbar: matches .toolbar
        '.fav-v2-toolbar{display:flex;gap:8px;margin-bottom:14px;align-items:center}' +
        '.fav-v2-search-wrap{position:relative;flex:1;min-width:120px}' +
        '.fav-v2-search-ico{position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b)}' +
        '.fav-v2-search-input{width:100%;padding:10px 12px 10px 34px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.10);border-radius:var(--radius-sm,8px);color:var(--text-primary,#f8fafc);font-size:13px;font-family:inherit;outline:none;transition:border-color .15s ease,box-shadow .15s ease;box-sizing:border-box}' +
        '.fav-v2-search-input:focus{border-color:rgba(6,182,212,0.55);box-shadow:0 0 0 3px rgba(6,182,212,0.12)}' +
        '.fav-v2-search-input::placeholder{color:var(--text-tertiary,#64748b)}' +
        // Sort select: matches .sort-select
        '.fav-v2-sort-select{height:36px;padding:0 12px;border-radius:var(--radius-sm,8px);border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);font-weight:700;font-size:11px;cursor:pointer;font-family:inherit;outline:none}' +
        // View toggle: matches .view-toggle / .view-chip
        '.fav-v2-view-toggle{display:flex;align-items:stretch;gap:4px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.10);border-radius:var(--radius-sm,8px);padding:4px;align-self:stretch}' +
        '.fav-v2-view-chip{flex:1;padding:0 12px;border-radius:6px;border:1px solid transparent;background:transparent;color:var(--text-secondary,#94a3b8);font-weight:800;font-size:11px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:all .15s ease;font-family:inherit}' +
        '.fav-v2-view-chip.active{background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);border-color:rgba(6,182,212,0.35);box-shadow:inset 0 0 0 1px rgba(6,182,212,0.20)}' +
        // Buttons: matches .btn / .btn-primary / .btn-ghost / .btn-danger
        '.fav-btn{height:44px;border-radius:var(--radius-sm,8px);padding:0 14px;font-weight:800;font-size:12px;border:1px solid transparent;cursor:pointer;transition:transform .15s ease,box-shadow .15s ease,filter .15s ease;font-family:inherit;display:inline-flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap}' +
        '.fav-btn:hover{transform:translateY(-1px)}' +
        '.fav-btn-primary{background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(6,182,212,0.08));border-color:rgba(6,182,212,0.40);color:var(--accent,#06b6d4)}' +
        '.fav-btn-primary:hover{box-shadow:0 8px 22px rgba(6,182,212,0.18)}' +
        '.fav-btn-ghost{background:rgba(255,255,255,0.04);border-color:rgba(255,255,255,0.10);color:var(--text-secondary,#94a3b8)}' +
        '.fav-btn-ghost:hover{background:rgba(255,255,255,0.08);color:var(--text-primary,#f8fafc)}' +
        '.fav-btn-danger{background:rgba(239,68,68,0.10);border-color:rgba(239,68,68,0.30);color:#fca5a5}' +
        '.fav-btn-danger:hover{box-shadow:0 8px 22px rgba(239,68,68,0.15)}' +
        '.fav-btn-warning{background:rgba(245,158,11,0.10);border-color:rgba(245,158,11,0.30);color:#fbbf24}' +
        '.fav-btn-warning:hover{box-shadow:0 8px 22px rgba(245,158,11,0.15)}' +
        // Category chips: matches .cat-chips / .cat-chip
        '.fav-v2-cat-chips{display:flex;gap:6px;margin-bottom:16px;overflow-x:auto;padding-bottom:4px;scrollbar-width:none}' +
        '.fav-v2-cat-chip{padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.03);color:var(--text-secondary,#94a3b8);font-weight:700;font-size:11px;cursor:pointer;white-space:nowrap;transition:all .15s ease;font-family:inherit;flex-shrink:0}' +
        '.fav-v2-cat-chip.active{border-color:rgba(6,182,212,0.45);background:rgba(6,182,212,0.10);color:var(--accent,#06b6d4)}' +
        '.fav-v2-cat-chip:hover:not(.active){background:rgba(255,255,255,0.06);color:var(--text-primary,#f8fafc)}' +
        // Grid cards: matches .loc-cards / .loc-card
        '.fav-v2-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}' +
        '@media(max-width:1100px){.fav-v2-grid{grid-template-columns:repeat(2,1fr)}}' +
        '@media(max-width:860px){.fav-v2-grid{grid-template-columns:repeat(2,1fr)}}' +
        '@media(max-width:560px){.fav-v2-grid{grid-template-columns:1fr}}' +
        '.fav-v2-card{position:relative;background:linear-gradient(160deg,rgba(255,255,255,0.04),rgba(255,255,255,0.01));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-lg,16px);overflow:hidden;cursor:pointer;transition:transform .25s ease,border-color .25s ease,box-shadow .25s ease}' +
        '.fav-v2-card::before{content:\'\';position:absolute;inset:0;background:radial-gradient(280px 180px at 50% 0%,rgba(6,182,212,0.10),transparent 70%);opacity:0;transition:opacity .3s ease;pointer-events:none;z-index:1}' +
        '.fav-v2-card:hover{transform:translateY(-4px);border-color:rgba(6,182,212,0.35);box-shadow:0 16px 40px rgba(6,182,212,0.15)}' +
        '.fav-v2-card:hover::before{opacity:1}' +
        '.fav-v2-card-hero{width:100%;height:140px;background-size:cover;background-position:center;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));position:relative}' +
        '.fav-v2-card-hero-fallback{background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(59,130,246,0.08));display:flex;align-items:center;justify-content:center;font-size:42px}' +
        '.fav-v2-card-badge{position:absolute;top:10px;left:10px;padding:4px 10px;border-radius:999px;background:rgba(11,15,25,0.85);border:1px solid rgba(255,255,255,0.20);font-size:11px;font-weight:800;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:inline-flex;align-items:center;gap:6px;z-index:2}' +
        '.fav-v2-card-dist{position:absolute;top:10px;right:10px;padding:4px 10px;border-radius:999px;background:rgba(11,15,25,0.85);border:1px solid rgba(255,255,255,0.20);font-size:11px;font-weight:800;color:var(--accent,#06b6d4);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);z-index:2}' +
        '.fav-v2-card-body{padding:14px;position:relative;z-index:2}' +
        '.fav-v2-card-name{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin-bottom:4px}' +
        '.fav-v2-card-region{font-size:11px;color:var(--text-secondary,#94a3b8);margin-bottom:8px}' +
        '.fav-v2-card-notes{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
        '.fav-v2-card-footer{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;border-top:1px solid rgba(255,255,255,0.06);gap:8px;position:relative;z-index:2}' +
        '.fav-v2-card-actions{display:inline-flex;gap:6px}' +
        // Icon buttons (card actions)
        '.fav-v2-icon-btn{width:36px;height:36px;border-radius:var(--radius-sm,8px);border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.04);cursor:pointer;font-size:14px;display:inline-flex;align-items:center;justify-content:center;transition:all .15s ease;font-family:inherit;color:var(--text-secondary,#94a3b8)}' +
        '.fav-v2-icon-btn:hover{background:rgba(255,255,255,0.10);color:var(--text-primary,#f8fafc)}' +
        '.fav-v2-icon-btn.danger:hover{background:rgba(239,68,68,0.15);border-color:rgba(239,68,68,0.35);color:#fca5a5}' +
        // Inline delete confirmation
        '.fav-v2-del-confirm{display:none;gap:6px;align-items:center;font-size:10px;color:#fca5a5}' +
        '.fav-v2-del-confirm.show{display:inline-flex}' +
        '.fav-v2-del-confirm-btn{padding:3px 8px;border-radius:4px;font-size:9px;font-weight:800;cursor:pointer;border:1px solid;font-family:inherit;transition:all .15s ease}' +
        '.fav-v2-del-confirm-yes{background:rgba(239,68,68,0.15);border-color:rgba(239,68,68,0.35);color:#fca5a5}' +
        '.fav-v2-del-confirm-yes:hover{background:rgba(239,68,68,0.25)}' +
        '.fav-v2-del-confirm-no{background:transparent;border-color:rgba(255,255,255,0.12);color:var(--text-secondary,#94a3b8)}' +
        '.fav-v2-del-confirm-no:hover{background:rgba(255,255,255,0.06)}' +
        // Table view
        '.fav-v2-table-wrap{width:100%;overflow-x:auto}' +
        '.fav-v2-table{width:100%;border-collapse:collapse;font-size:13px}' +
        '.fav-v2-table th{text-align:left;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.06);font-size:10px;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.7px;font-weight:800}' +
        '.fav-v2-table td{padding:12px 14px;border-bottom:1px solid rgba(255,255,255,0.06);vertical-align:middle}' +
        '.fav-v2-table tbody tr{transition:background .15s ease}' +
        '.fav-v2-table tbody tr:hover td{background:rgba(255,255,255,0.02)}' +
        '.fav-v2-table-thumb{width:44px;height:44px;border-radius:10px;background-size:cover;background-position:center;border:1px solid rgba(255,255,255,0.10);display:inline-block;vertical-align:middle;margin-right:12px;background-color:rgba(255,255,255,0.04)}' +
        '.fav-v2-table-name{font-weight:700;color:var(--text-primary,#f8fafc)}' +
        '.fav-v2-table-meta{font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:2px}' +
        '.fav-v2-table-dist{font-family:\'Outfit\',sans-serif;font-weight:800;color:var(--accent,#06b6d4)}' +
        '.fav-v2-table-cat{font-size:11px;color:var(--text-secondary,#94a3b8)}' +
        // Empty state
        '.fav-v2-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 24px;text-align:center;min-height:280px}' +
        '.fav-v2-empty-ico{width:80px;height:80px;border-radius:20px;background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(16,185,129,0.10));border:1px solid rgba(6,182,212,0.20);display:flex;align-items:center;justify-content:center;font-size:36px;margin-bottom:20px;box-shadow:0 0 32px rgba(6,182,212,0.12)}' +
        '.fav-v2-empty-title{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:18px;color:var(--text-primary,#f8fafc);margin:0 0 8px}' +
        '.fav-v2-empty-desc{font-size:13px;color:var(--text-secondary,#94a3b8);max-width:340px;line-height:1.55;margin:0 0 24px}' +
        // Edit subpanel (matches .disc-side / .fav-side from mockup)
        '.fav-v2-edit-header{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:16px;margin-bottom:6px;color:var(--text-primary,#f8fafc)}' +
        '.fav-v2-edit-sub{font-size:11px;color:var(--text-secondary,#94a3b8);margin-bottom:16px;line-height:1.45}' +
        '.fav-v2-field{margin-bottom:14px}' +
        '.fav-v2-field-label{display:block;font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:6px}' +
        '.fav-v2-field-input{width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.10);border-radius:var(--radius-sm,8px);padding:10px 12px;color:var(--text-primary,#f8fafc);font-size:13px;font-family:inherit;outline:none;transition:border-color .15s ease,box-shadow .15s ease;box-sizing:border-box}' +
        '.fav-v2-field-input:focus{border-color:rgba(6,182,212,0.55);box-shadow:0 0 0 3px rgba(6,182,212,0.12)}' +
        '.fav-v2-field-input::placeholder{color:var(--text-tertiary,#64748b)}' +
        '.fav-v2-field-textarea{resize:vertical;min-height:80px}' +
        '.fav-v2-field-select{width:100%;padding:10px 12px;border-radius:var(--radius-sm,8px);border:1px solid rgba(255,255,255,0.10);background:rgba(255,255,255,0.05);color:var(--text-primary,#f8fafc);font-size:13px;font-family:inherit;outline:none;cursor:pointer}' +
        '.fav-v2-edit-actions{display:flex;gap:8px;margin-top:8px}' +
        '.fav-v2-btn-save{flex:1;height:44px;border-radius:var(--radius-sm,8px);padding:0 14px;font-weight:800;font-size:12px;border:1px solid rgba(6,182,212,0.40);background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(6,182,212,0.08));color:var(--accent,#06b6d4);cursor:pointer;transition:all .15s ease;font-family:inherit;display:inline-flex;align-items:center;justify-content:center;gap:8px}' +
        '.fav-v2-btn-save:hover{box-shadow:0 8px 22px rgba(6,182,212,0.18);transform:translateY(-1px)}' +
        // Location preview in edit form
        '.fav-v2-loc-preview{width:100%;height:120px;border-radius:var(--radius,12px);margin-bottom:14px;background-size:cover;background-position:center;border:1px solid rgba(255,255,255,0.10);background-color:rgba(255,255,255,0.03);display:flex;align-items:center;justify-content:center;font-size:40px;position:relative;overflow:hidden}' +
        '.fav-v2-loc-preview .fav-v2-loc-badge{position:absolute;bottom:10px;left:10px;padding:4px 10px;border-radius:999px;background:rgba(11,15,25,0.85);border:1px solid rgba(255,255,255,0.20);font-size:11px;font-weight:800;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}' +
        // Bulk selection
        '.fav-v2-select-all-wrap{display:inline-flex;align-items:center;gap:5px;cursor:pointer;padding:4px 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.08);background:rgba(255,255,255,0.02);font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);white-space:nowrap;user-select:none}' +
        '.fav-v2-select-all-wrap:hover{border-color:rgba(255,255,255,0.18);color:var(--text-primary,#f8fafc)}' +
        '.fav-v2-select-all-wrap input[type=checkbox]{accent-color:var(--accent,#06b6d4);width:14px;height:14px;cursor:pointer}' +
        '.fav-v2-select-all-label{font-size:11px}' +
        '.fav-v2-card-chk{position:absolute;top:8px;left:8px;z-index:5;width:22px;height:22px;border-radius:6px;background:rgba(11,15,25,0.7);border:1px solid rgba(255,255,255,0.2);display:flex;align-items:center;justify-content:center;cursor:pointer;backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);transition:all .15s ease}' +
        '.fav-v2-card-chk:hover{background:rgba(11,15,25,0.9);border-color:var(--accent,#06b6d4)}' +
        '.fav-v2-card-chk input[type=checkbox]{accent-color:var(--accent,#06b6d4);width:14px;height:14px;cursor:pointer}' +
        '.fav-v2-chk-wrap{display:flex;align-items:center;justify-content:center;cursor:pointer}' +
        '.fav-v2-chk-wrap input[type=checkbox]{accent-color:var(--accent,#06b6d4);width:14px;height:14px;cursor:pointer}' +
        // Bulk action bar
        '.fav-v2-bulk-bar{display:none;align-items:center;justify-content:space-between;padding:10px 14px;margin-bottom:14px;background:rgba(239,68,68,0.06);border:1px solid rgba(239,68,68,0.20);border-radius:var(--radius-sm,8px);font-size:12px;color:var(--text-primary,#f8fafc)}' +
        '.fav-v2-bulk-bar.show{display:flex}' +
        '.fav-v2-bulk-count{font-weight:700}' +
        '.fav-v2-bulk-actions{display:flex;gap:8px}';

    s.textContent = css;
    document.head.appendChild(s);
  }

  // ── Bulk selection state ────────────────────────────────────────────
  var _selectedIds = {};
  function _toggleSelect(id) {
    if (_selectedIds[id]) { delete _selectedIds[id]; } else { _selectedIds[id] = true; }
  }
  function _selectAll(ids) {
    _selectedIds = {};
    for (var i = 0; i < ids.length; i++) { _selectedIds[ids[i]] = true; }
  }
  function _deselectAll() { _selectedIds = {}; }
  function _countSelected() { return Object.keys(_selectedIds).length; }

  // ── Build functions ──────────────────────────────────────────────────

  function _buildHero(places) {
    var total = places.length;
    var minDist = null;
    for (var i = 0; i < places.length; i++) {
      if (places[i].dist != null && (minDist == null || places[i].dist < minDist)) {
        minDist = places[i].dist;
      }
    }
    var home = _readHomeLocation();
    var distText = minDist != null ? (minDist + ' km') : '\u2014';

    return '<div class="fav-v2-hero">' +
      '<div class="fav-v2-hero-ico" aria-hidden="true">\u2b50</div>' +
      '<div class="fav-v2-hero-body">' +
        '<div class="fav-v2-hero-title">Your Favourite Locations</div>' +
        '<div class="fav-v2-hero-stats">' +
          '<span>\ud83d\udccd <strong>' + total + '</strong> saved</span>' +
          '<span>\ud83d\udcd0 <strong style="color:var(--accent,#06b6d4)">' + distText + '</strong> nearest</span>' +
          '<span>\ud83c\udff7\ufe0f <strong style="color:var(--warning,#f59e0b)">' + _countCategories(places) + '</strong> categories</span>' +
        '</div>' +
      '</div>' +
      '<div class="fav-v2-hero-home">' +
        '<div style="font-size:9px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px">Home Base</div>' +
        '<b>' + _esc(home.name) + '</b>' +
      '</div>' +
      '</div>';
  }

  function _buildToolbar(activeSort) {
    return '<div class="fav-v2-toolbar">' +
      '<label class="fav-v2-select-all-wrap" title="Select\/deselect all" aria-label="Select all">' +
        '<input type="checkbox" class="fav-v2-select-all" id="fav-select-all">' +
        '<span class="fav-v2-select-all-label">Select All</span>' +
      '</label>' +
      '<div class="fav-v2-search-wrap">' +
        '<span class="fav-v2-search-ico" aria-hidden="true">\ud83d\udd0d</span>' +
        '<input class="fav-v2-search-input" type="text" id="fav-panel-search" placeholder="Search saved locations\u2026" aria-label="Search saved locations">' +
      '</div>' +
      '<select class="fav-v2-sort-select" id="fav-sort-select" aria-label="Sort order">' +
        '<option value="az"' + (activeSort === 'az' ? ' selected' : '') + '>\ud83d\udd24 A-Z</option>' +
        '<option value="nearby"' + (activeSort === 'nearby' ? ' selected' : '') + '>\ud83d\udccd Nearby</option>' +
        '<option value="recent"' + (activeSort === 'recent' ? ' selected' : '') + '>\ud83c\udd95 Recent</option>' +
      '</select>' +
      '<button class="fav-btn fav-btn-primary" id="fav-add-btn" type="button"><span aria-hidden="true">\uff0b</span> Add Location</button>' +
      '</div>';
  }

  function _buildCatChips(places, activeCat) {
    activeCat = activeCat || 'All';
    var counts = {};
    for (var i = 0; i < places.length; i++) {
      var cat = places[i].category || 'Other';
      counts[cat] = (counts[cat] || 0) + 1;
    }
    var total = places.length;
    var html = '<div class="fav-v2-cat-chips" role="group" aria-label="Category filter">' +
      '<button class="fav-v2-cat-chip' + (activeCat === 'All' ? ' active' : '') + '" data-cat="all" type="button">All (' + total + ')</button>';
    for (var c = 1; c < ALL_CATS.length; c++) {
      var cn = ALL_CATS[c];
      var cnt = counts[cn] || 0;
      if (cnt === 0 && activeCat !== cn) continue;
      html += '<button class="fav-v2-cat-chip' + (activeCat === cn ? ' active' : '') + '" data-cat="' + cn + '" type="button">' + (CAT_EMOJI[cn] || '\ud83d\udccd') + ' ' + cn + (cnt > 0 ? ' (' + cnt + ')' : '') + '</button>';
    }
    html += '</div>';
    return html;
  }

  function _buildGridCard(p, idx) {
    var ico = CAT_EMOJI[p.category] || '\ud83d\udccd';

    var imgHtml;
    if (p.image && p.image.indexOf('http') === 0) {
      imgHtml = '<div class="fav-v2-card-hero" style="background-image:url(\'' + _escUrl(p.image) + '\')">';
    } else {
      imgHtml = '<div class="fav-v2-card-hero fav-v2-card-hero-fallback">' + ico + '</div>';
    }
    imgHtml +=
      '<div class="fav-v2-card-badge">' + ico + ' ' + _esc(p.category || 'Other') + '</div>' +
      (p.dist != null ? '<div class="fav-v2-card-dist">\ud83d\udccd ' + p.dist + ' km</div>' : '') +
      '</div>';

    return '<div class="fav-v2-card fav-v2-card-item" data-fav-idx="' + idx + '" data-cat="' + (p.category || 'Other') + '" data-id="' + (p.id || '') + '" tabindex="0" role="button" aria-label="View ' + _esc(p.name) + '">' +
      '<label class="fav-v2-card-chk" onclick="event.stopPropagation()" aria-label="Select ' + _esc(p.name) + '">' +
        '<input type="checkbox" class="fav-v2-chk" data-id="' + (p.id || '') + '">' +
      '</label>' +
      imgHtml +
      '<div class="fav-v2-card-body">' +
        '<div class="fav-v2-card-name">' + _esc(p.name) + '</div>' +
        '<div class="fav-v2-card-region">' + _esc(p.region || 'Saved Location') + '</div>' +
        (p.notes ? '<div class="fav-v2-card-notes">' + _esc(p.notes) + '</div>' : '') +
      '</div>' +
      '<div class="fav-v2-card-footer">' +
        '<div class="fav-v2-card-actions">' +
          '<button class="fav-v2-icon-btn fav-map-btn" data-lat="' + p.lat + '" data-lon="' + p.lon + '" data-name="' + _esc(p.name) + '" aria-label="Open map" type="button">\ud83d\uddfa\ufe0f</button>' +
          '<button class="fav-v2-icon-btn fav-edit-btn" data-id="' + p.id + '" aria-label="Edit" type="button">\u270e</button>' +
          '<button class="fav-v2-icon-btn danger fav-del-btn" data-id="' + p.id + '" data-name="' + _esc(p.name) + '" aria-label="Delete" type="button">\u00d7</button>' +
        '</div>' +
        '<span class="fav-v2-del-confirm" data-del-confirm="' + p.id + '">' +
          '<span>Delete?</span>' +
          '<button class="fav-v2-del-confirm-btn fav-v2-del-confirm-yes" data-del-yes="' + p.id + '">Yes</button>' +
          '<button class="fav-v2-del-confirm-btn fav-v2-del-confirm-no" data-del-no="' + p.id + '">No</button>' +
        '</span>' +
      '</div>' +
      '</div>';
  }

  function _buildTableRow(p, idx) {
    var ico = CAT_EMOJI[p.category] || '\ud83d\udccd';
    var thumbStyle = (p.image && p.image.indexOf('http') === 0)
      ? ' style="background-image:url(\'' + _escUrl(p.image) + '\')"'
      : ' style="background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(59,130,246,0.06));display:inline-flex;align-items:center;justify-content:center;font-size:18px"';
    var thumbContent = (p.image && p.image.indexOf('http') === 0) ? '' : ico;

    return '<tr class="fav-v2-card-item" data-fav-idx="' + idx + '" data-cat="' + (p.category || 'Other') + '" data-id="' + (p.id || '') + '">' +
      '<td style="width:36px"><label class="fav-v2-chk-wrap" onclick="event.stopPropagation()"><input type="checkbox" class="fav-v2-chk" data-id="' + (p.id || '') + '"></label></td>' +
      '<td><div style="width:20px;height:20px;border-radius:6px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.10);display:grid;place-items:center;font-size:10px;cursor:grab;color:var(--text-tertiary,#64748b)">\u22ee\u22ee</div></td>' +
      '<td><div style="display:flex;align-items:center">' +
        '<span class="fav-v2-table-thumb"' + thumbStyle + '>' + thumbContent + '</span>' +
        '<div><div class="fav-v2-table-name">' + _esc(p.name) + '</div><div class="fav-v2-table-meta">' + _esc((p.notes || '').slice(0, 60)) + '</div></div>' +
      '</div></td>' +
      '<td><span class="fav-v2-table-cat">' + ico + ' ' + _esc(p.category || 'Other') + '</span></td>' +
      '<td><span class="fav-v2-table-cat">' + _esc(p.region || '\u2014') + '</span></td>' +
      '<td><div class="fav-v2-table-dist">' + (p.dist != null ? p.dist + ' km' : '\u2014') + '</div></td>' +
      '<td>' +
        '<div class="fav-v2-card-actions">' +
          '<button class="fav-v2-icon-btn fav-map-btn" data-lat="' + p.lat + '" data-lon="' + p.lon + '" data-name="' + _esc(p.name) + '" aria-label="Open map" type="button">\ud83d\uddfa\ufe0f</button>' +
          '<button class="fav-v2-icon-btn fav-edit-btn" data-id="' + p.id + '" aria-label="Edit" type="button">\u270e</button>' +
          '<button class="fav-v2-icon-btn danger fav-del-btn" data-id="' + p.id + '" data-name="' + _esc(p.name) + '" aria-label="Delete" type="button">\u00d7</button>' +
        '</div>' +
        '<span class="fav-v2-del-confirm" data-del-confirm="' + p.id + '">' +
          '<span>Delete?</span>' +
          '<button class="fav-v2-del-confirm-btn fav-v2-del-confirm-yes" data-del-yes="' + p.id + '">Yes</button>' +
          '<button class="fav-v2-del-confirm-btn fav-v2-del-confirm-no" data-del-no="' + p.id + '">No</button>' +
        '</span>' +
      '</td>' +
      '</tr>';
  }

  function _buildEmptyState() {
    return '<div class="fav-v2-empty" id="fav-empty-state">' +
      '<div class="fav-v2-empty-ico">\u2b50</div>' +
      '<h3 class="fav-v2-empty-title">No favourites saved yet</h3>' +
      '<p class="fav-v2-empty-desc">Save trailheads, campsites, viewpoints and peaks from the map or trip planner to build your personal adventure map.</p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center">' +
        '<button class="fav-btn fav-btn-primary" id="fav-empty-add-btn" type="button"><span aria-hidden="true">\uff0b</span> Add your first location</button>' +
        '<button class="fav-btn fav-btn-ghost" id="fav-empty-map-btn" type="button">\ud83d\uddfa\ufe0f Explore Map</button>' +
      '</div>' +
      '</div>';
  }

  function _buildEditForm(isNew, place) {
    place = place || {};
    isNew = isNew !== false;

    var titleText = isNew ? 'Location Details' : 'Edit Location';
    var subText = isNew
      ? 'Review and edit the details for this saved location. Name, category, coordinates, and notes.'
      : 'Update location details, notes, or category.';

    var catOptions = '';
    for (var c = 1; c < ALL_CATS.length; c++) {
      catOptions += '<option value="' + ALL_CATS[c] + '"' + (place.category === ALL_CATS[c] ? ' selected' : '') + '>' + (CAT_EMOJI[ALL_CATS[c]] || '') + ' ' + ALL_CATS[c] + '</option>';
    }

    var catLabel = place.category && ALL_CATS.indexOf(place.category) >= 1 ? place.category : 'Other';
    var previewEmoji = CAT_EMOJI[catLabel] || '\ud83d\udccd';
    var previewGrad = CAT_HERO[catLabel] || CAT_HERO['Other'];

    var html = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc)">' +
      '<div class="fav-v2-edit-header" id="fav-edit-title">' + _esc(titleText) + '</div>' +
      '<div class="fav-v2-edit-sub">' + subText + '</div>' +
      // Location preview matching mockup
      '<div class="fav-v2-loc-preview" style="background:' + previewGrad + '">' +
        '<span>' + previewEmoji + '</span>' +
        '<div class="fav-v2-loc-badge">' + _esc(catLabel) + '</div>' +
      '</div>' +
      '<div class="fav-v2-field">' +
        '<label class="fav-v2-field-label" for="fav-field-name">Name</label>' +
        '<input class="fav-v2-field-input" id="fav-field-name" type="text" placeholder="e.g., Sierra Nevada" value="' + _esc(place.name || '') + '" autocomplete="off">' +
      '</div>' +
      '<div class="fav-v2-field">' +
        '<label class="fav-v2-field-label" for="fav-field-region">Region</label>' +
        '<input class="fav-v2-field-input" id="fav-field-region" type="text" placeholder="e.g., Andaluc\u00eda, ES" value="' + _esc(place.region || '') + '" autocomplete="off">' +
      '</div>' +
      '<div class="fav-v2-field">' +
        '<label class="fav-v2-field-label" for="fav-field-cat">Category</label>' +
        '<select class="fav-v2-field-select" id="fav-field-cat">' + catOptions + '</select>' +
      '</div>' +
      '<div class="fav-v2-field">' +
        '<label class="fav-v2-field-label" for="fav-field-lat">Latitude</label>' +
        '<input class="fav-v2-field-input" id="fav-field-lat" type="number" step="any" placeholder="37.1649" value="' + (place.lat != null ? place.lat : '') + '">' +
      '</div>' +
      '<div class="fav-v2-field">' +
        '<label class="fav-v2-field-label" for="fav-field-lon">Longitude</label>' +
        '<input class="fav-v2-field-input" id="fav-field-lon" type="number" step="any" placeholder="-3.5984" value="' + (place.lon != null ? place.lon : '') + '">' +
      '</div>' +
      '<div class="fav-v2-field">' +
        '<label class="fav-v2-field-label" for="fav-field-notes">Notes</label>' +
        '<textarea class="fav-v2-field-input fav-v2-field-textarea" id="fav-field-notes" placeholder="Access notes, best season, water sources...">' + _esc(place.notes || '') + '</textarea>' +
      '</div>' +
      '<div class="fav-v2-edit-actions">' +
        '<button class="fav-v2-btn-save" id="fav-edit-save" type="button">\ud83d\udcbe ' + (isNew ? 'Save Location' : 'Update Location') + '</button>' +
        (!isNew ? '<button class="fav-btn fav-btn-danger" id="fav-edit-delete" type="button">\ud83d\uddd1\ufe0f Delete</button>' : '') +
        '<button class="fav-btn fav-btn-ghost" id="fav-edit-clear" type="button">Clear</button>' +
      '</div>' +
      '</div>';
    return html;
  }

  function _buildCondensedView(places, total) {
    var home = _readHomeLocation();
    var minDist = null;
    for (var i = 0; i < places.length; i++) {
      if (places[i].dist != null && (minDist == null || places[i].dist < minDist)) {
        minDist = places[i].dist;
      }
    }
    var distText = minDist != null ? (minDist + ' km') : '\u2014';

    var html = '<div class="fav-v2-condensed">' +
      '<div class="fav-v2-condensed-header">' +
        '<div style="font-size:24px;margin-bottom:6px">\u2b50</div>' +
        '<div class="fav-v2-condensed-title">Saved Favourites</div>' +
        '<div class="fav-v2-condensed-sub">\ud83d\udccd ' + _esc(home.name) + ' \u00b7 ' + total + ' saved locations</div>' +
      '</div>' +
      '<div class="fav-v2-mini-stats">' +
        '<div class="fav-v2-mini-stat"><div class="v">' + total + '</div><div class="l">Saved</div></div>' +
        '<div class="fav-v2-mini-stat"><div class="v" style="color:var(--accent,#06b6d4)">' + distText + '</div><div class="l">Nearest</div></div>' +
        '<div class="fav-v2-mini-stat"><div class="v" style="color:#f59e0b">' + _countCategories(places) + '</div><div class="l">Categories</div></div>' +
      '</div>' +
      '<div class="fav-v2-featured">' +
        '<div class="fav-v2-featured-title">Featured Places</div>';

    for (var k = 0; k < Math.min(places.length, 4); k++) {
      var p = places[k];
      var ico = CAT_EMOJI[p.category] || '\ud83d\udccd';
      html += '<div class="fav-v2-featured-item fav-v2-card-item" data-fav-idx="' + k + '">' +
        '<div style="width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:16px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);flex-shrink:0">' + ico + '</div>' +
        '<div style="flex:1;min-width:0">' +
          '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(p.name) + '</div>' +
          '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(p.region || 'Saved Location') + '</div>' +
        '</div>' +
        '<div style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0">' + (p.dist != null ? p.dist + ' km' : '') + '</div>' +
        '</div>';
    }
    html += '</div>' +
      '<button type="button" class="panel-open-full-btn" id="favourites-panel-open-full"><span style="font-size:15px">\u29f6</span> Open Favourites Gallery (' + total + ')</button>' +
      '</div>';
    return html;
  }

  function _buildFullView(places) {
    var total = places.length;
    if (total === 0) {
      return _buildEmptyState();
    }

    var sortOrder = _getSortOrder();
    var viewMode = _getViewMode();
    var home = _readHomeLocation();

    // ── Page header (matches mockup fav-header with inline hero+banner+view toggle) ──
    var html = '<div class="fav-v2-full">' +
      '<div class="fav-v2-header">' +
        '<div class="fav-v2-header-actions">' +
          _buildHero(places) +
          '<div class="fav-v2-view-toggle" role="group" aria-label="View mode">' +
            '<button class="fav-v2-view-chip' + (viewMode === 'grid' ? ' active' : '') + '" id="fav-btn-grid" data-view="grid" type="button">\u25a6 Grid</button>' +
            '<button class="fav-v2-view-chip' + (viewMode === 'table' ? ' active' : '') + '" id="fav-btn-table" data-view="table" type="button">\u2630 Table</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      _buildToolbar(sortOrder) +
      _buildCatChips(places, 'All') +

    // Bulk action bar (hidden by default, shown when items selected)
    '<div class="fav-v2-bulk-bar" id="fav-bulk-bar">' +
      '<span><span class="fav-v2-bulk-count" id="fav-bulk-count">0</span> selected</span>' +
      '<div class="fav-v2-bulk-actions">' +
        '<button class="fav-btn fav-btn-danger" id="fav-bulk-delete" type="button">\ud83d\uddd1\ufe0f Delete Selected</button>' +
        '<button class="fav-btn fav-btn-ghost" id="fav-bulk-clear" type="button">Clear</button>' +
      '</div>' +
    '</div>';

    // Grid view
    html += '<div id="fav-grid-container" class="fav-v2-grid"' + (viewMode === 'table' ? ' style="display:none"' : '') + '>';
    for (var i = 0; i < places.length; i++) {
      html += _buildGridCard(places[i], i);
    }
    html += '</div>';

    // Table view
    html += '<div id="fav-table-container" class="fav-v2-table-wrap"' + (viewMode === 'grid' ? ' style="display:none"' : '') + '>' +
      '<table class="fav-v2-table"><thead><tr>' +
        '<th style="width:36px" scope="col"><span class="sr-only">Select</span></th><th style="width:44px">#</th><th>Location</th><th>Category</th><th>Region</th><th style="width:110px">Distance</th><th style="width:140px">Actions</th>' +
      '</tr></thead><tbody>';
    for (var j = 0; j < places.length; j++) {
      html += _buildTableRow(places[j], j);
    }
    html += '</tbody></table></div>';

    html += '</div>';
    return html;
  }

  function _buildHtml(places) {
    _injectCss();
    var sorted = _sortPlaces(places);

    return '<div class="fav-v2-root">' +
      '<div class="sheet-condensed">' +
        _buildCondensedView(sorted, sorted.length) +
      '</div>' +
      '<div class="sheet-full-only">' +
        _buildFullView(sorted) +
      '</div>' +
      '</div>';
  }

  // ── Open edit subpanel ──────────────────────────────────────────────
  function _openEditPanel(slotEl, props, isNew, placeObj) {
    if (typeof window === 'undefined' || !window.globalRightInspector || typeof window.globalRightInspector.openSubPanel !== 'function') {
      return;
    }

    window.globalRightInspector.openSubPanel('fav-edit', {
      title: isNew ? 'Location Details' : 'Edit Location',
      icon: '\u2b50',
      props: { html: _buildEditForm(isNew, placeObj), isNew: isNew, place: placeObj }
    });

    setTimeout(function () {
      var container = document.querySelector('#fav-edit .inspector-subpanel-content') ||
                      document.getElementById('fav-edit-content') ||
                      document.querySelector('[data-subpanel="fav-edit"]');
      if (!container) return;

      var saveBtn = container.querySelector('#fav-edit-save');
      var clearBtn = container.querySelector('#fav-edit-clear');
      var deleteBtn = container.querySelector('#fav-edit-delete');

      if (saveBtn) {
        saveBtn.addEventListener('click', function () {
          var name = (container.querySelector('#fav-field-name') || {}).value || '';
          name = name.trim();
          if (!name) {
            if (typeof globalShowToast === 'function') globalShowToast('Name is required.', 'warning');
            return;
          }
          var updated = {
            id: (placeObj && placeObj.id) || 'fav-' + Date.now(),
            name: name,
            region: ((container.querySelector('#fav-field-region') || {}).value || '').trim(),
            category: (container.querySelector('#fav-field-cat') || {}).value || 'Other',
            lat: parseFloat((container.querySelector('#fav-field-lat') || {}).value) || 0,
            lon: parseFloat((container.querySelector('#fav-field-lon') || {}).value) || 0,
            notes: ((container.querySelector('#fav-field-notes') || {}).value || '').trim()
          };
          if (placeObj && placeObj.image) updated.image = placeObj.image;
          if (placeObj && placeObj.wiki) updated.wiki = placeObj.wiki;

          _savePlace(updated, function () {
            mount(slotEl, props);
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
            if (typeof globalShowToast === 'function') {
              globalShowToast(isNew ? '\u2b50 Location saved.' : '\u2705 Location updated.', 'success');
            }
          });
        });
      }

      if (deleteBtn && placeObj && placeObj.id) {
        deleteBtn.addEventListener('click', function () {
          _deletePlace(placeObj.id, function () {
            mount(slotEl, props);
            try { window.globalRightInspector.closeSubPanel(); } catch (_) {}
            if (typeof globalShowToast === 'function') globalShowToast('\ud83d\uddd1\ufe0f Location deleted.', 'info');
          });
        });
      }

      if (clearBtn) {
        clearBtn.addEventListener('click', function () {
          var fields = container.querySelectorAll('.fav-v2-field-input, .fav-v2-field-select');
          for (var f = 0; f < fields.length; f++) {
            if (fields[f].tagName === 'SELECT') {
              fields[f].value = 'Other';
            } else {
              fields[f].value = '';
            }
          }
          var title = container.querySelector('#fav-edit-title');
          if (title) title.textContent = 'Add Location';
        });
      }
    }, 150);
  }

  // ── Open detail subpanel (card click) ────────────────────────────────
  function _openDetailSubpanel(placeObj) {
    if (!placeObj) return;
    if (typeof window === 'undefined' || !window.globalRightInspector || typeof window.globalRightInspector.openSubPanel !== 'function') return;

    var ico = CAT_EMOJI[placeObj.category] || '\ud83d\udccd';
    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc)">' +
      '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08))">' +
        '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3)">' + ico + '</div>' +
        '<div>' +
          '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800">' + _esc(placeObj.name) + '</div>' +
          '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px">\ud83d\udccd ' + _esc(placeObj.region || placeObj.category || '') + '</div>' +
        '</div>' +
      '</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px">' +
        '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center"><div style="font-size:16px;font-weight:800;font-family:\'Outfit\',sans-serif">' + (placeObj.dist != null ? placeObj.dist + ' km' : '\u2014') + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8)">From Home Base</div></div>' +
        '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center"><div style="font-size:16px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif">' + _esc(placeObj.category || 'Other') + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8)">Category</div></div>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);margin-bottom:18px">' +
        '<p><strong style="color:var(--text-primary,#f8fafc)">Notes:</strong> ' + _esc(placeObj.notes || 'No additional notes.') + '</p>' +
      '</div>' +
      '<div style="display:flex;gap:8px">' +
        '<button type="button" class="fav-btn fav-btn-primary fav-map-btn" data-lat="' + placeObj.lat + '" data-lon="' + placeObj.lon + '" data-name="' + _esc(placeObj.name) + '">\ud83d\uddfa\ufe0f Open on Map</button>' +
      '</div>' +
      '</div>';

    window.globalRightInspector.openSubPanel('fav-detail', {
      title: placeObj.name,
      icon: ico,
      props: { html: detailHtml, place: placeObj }
    });

    // Wire the map button inside the subpanel
    setTimeout(function () {
      var container = document.querySelector('#fav-detail .inspector-subpanel-content') ||
                      document.querySelector('[data-subpanel="fav-detail"]');
      if (!container) return;
      var mapBtn = container.querySelector('.fav-map-btn');
      if (mapBtn) {
        mapBtn.addEventListener('click', function () {
          var lat = parseFloat(mapBtn.getAttribute('data-lat'));
          var lon = parseFloat(mapBtn.getAttribute('data-lon'));
          var name = mapBtn.getAttribute('data-name');
          if (!isNaN(lat) && !isNaN(lon) && window.globalOpenMapView) {
            window.globalOpenMapView(lat, lon, name);
          }
        });
      }
    }, 150);
  }

  // ── Mount ────────────────────────────────────────────────────────────
  var _slotEl = null;
  var _props = null;

  function mount(slotEl, props) {
    _slotEl = slotEl;
    _props = props;
    if (!slotEl) return;

    var places = _enrichPlaces(_loadFromLocal() || []);
    var isFull = slotEl.classList.contains('sheet-full-only') ||
                 (slotEl.parentNode && slotEl.parentNode.classList.contains('sheet-full-only'));

    if (!isFull) {
      slotEl.innerHTML = _buildHtml(places);
    } else {
      // If mounted directly into sheet-full-only, build condensed+full
      slotEl.innerHTML = _buildHtml(places);
    }

    // ── Wire events ──────────────────────────────────────────────────────

    // Open full button
    var cta = slotEl.querySelector('#favourites-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Search filter
    var searchInput = slotEl.querySelector('#fav-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var q = searchInput.value.toLowerCase().trim();
        var cards = slotEl.querySelectorAll('.fav-v2-card-item');
        for (var i = 0; i < cards.length; i++) {
          var txt = cards[i].textContent.toLowerCase();
          cards[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
        }
      });
    }

    // Sort select
    var sortSelect = slotEl.querySelector('#fav-sort-select');
    if (sortSelect) {
      sortSelect.addEventListener('change', function () {
        var val = sortSelect.value;
        _setSortOrder(val);
        mount(slotEl, props);
      });
    }

    // View toggle
    var viewChips = slotEl.querySelectorAll('.fav-v2-view-chip');
    for (var v = 0; v < viewChips.length; v++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          var view = chip.getAttribute('data-view');
          _setViewMode(view);
          mount(slotEl, props);
        });
      })(viewChips[v]);
    }

    // Category filter chips
    var catBtns = slotEl.querySelectorAll('.fav-v2-cat-chip');
    for (var c = 0; c < catBtns.length; c++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var k = 0; k < catBtns.length; k++) {
            catBtns[k].classList.remove('active');
          }
          btn.classList.add('active');

          var cat = btn.getAttribute('data-cat');
          var cards = slotEl.querySelectorAll('.fav-v2-card-item');
          for (var i = 0; i < cards.length; i++) {
            var itemCat = cards[i].getAttribute('data-cat');
            cards[i].style.display = (cat === 'all' || itemCat === cat) ? '' : 'none';
          }
        });
      })(catBtns[c]);
    }

    // Add Location button
    var addBtn = slotEl.querySelector('#fav-add-btn');
    if (addBtn) {
      addBtn.addEventListener('click', function () {
        _openEditPanel(slotEl, props, true, null);
      });
    }

    // ── Bulk selection events ──────────────────────────────────────
    var selectAllChk = slotEl.querySelector('#fav-select-all');
    var bulkBar = slotEl.querySelector('#fav-bulk-bar');
    var bulkCount = slotEl.querySelector('#fav-bulk-count');
    var bulkDeleteBtn = slotEl.querySelector('#fav-bulk-delete');
    var bulkClearBtn = slotEl.querySelector('#fav-bulk-clear');

    function _updateBulkBar() {
      var count = _countSelected();
      if (bulkCount) bulkCount.textContent = count;
      if (bulkBar) bulkBar.classList.toggle('show', count > 0);
      if (selectAllChk) {
        var allChks = slotEl.querySelectorAll('.fav-v2-chk');
        selectAllChk.checked = count === allChks.length && allChks.length > 0;
        selectAllChk.indeterminate = count > 0 && count < allChks.length;
      }
    }

    // Select All checkbox
    if (selectAllChk) {
      selectAllChk.addEventListener('change', function () {
        var allChks = slotEl.querySelectorAll('.fav-v2-chk');
        var allIds = [];
        allChks.forEach(function (chk) {
          chk.checked = selectAllChk.checked;
          var id = chk.getAttribute('data-id');
          if (id) allIds.push(id);
        });
        if (selectAllChk.checked) {
          _selectAll(allIds);
        } else {
          _deselectAll();
        }
        _updateBulkBar();
      });
    }

    // Individual checkboxes
    slotEl.querySelectorAll('.fav-v2-chk').forEach(function (chk) {
      chk.addEventListener('change', function () {
        var id = chk.getAttribute('data-id');
        if (id) _toggleSelect(id);
        _updateBulkBar();
      });
    });

    // Bulk delete
    if (bulkDeleteBtn) {
      bulkDeleteBtn.addEventListener('click', function () {
        var ids = Object.keys(_selectedIds);
        if (ids.length === 0) return;
        if (typeof globalShowToast === 'function') globalShowToast('\ud83d\uddd1\ufe0f Deleting ' + ids.length + ' location' + (ids.length > 1 ? 's' : '') + '\u2026', 'info');
        _deletePlacesBatch(ids, function () {
          mount(slotEl, props);
        });
      });
    }

    // Bulk clear
    if (bulkClearBtn) {
      bulkClearBtn.addEventListener('click', function () {
        _deselectAll();
        slotEl.querySelectorAll('.fav-v2-chk').forEach(function (chk) { chk.checked = false; });
        _updateBulkBar();
      });
    }

    // ── Empty state add button ──────────────────────────────────────
    var emptyAddBtn = slotEl.querySelector('#fav-empty-add-btn');
    if (emptyAddBtn) {
      emptyAddBtn.addEventListener('click', function () {
        _openEditPanel(slotEl, props, true, null);
      });
    }

    // Empty state map button
    var emptyMapBtn = slotEl.querySelector('#fav-empty-map-btn');
    if (emptyMapBtn) {
      emptyMapBtn.addEventListener('click', function () {
        if (typeof window.globalOpenMapView === 'function') {
          var home = _readHomeLocation();
          window.globalOpenMapView(home.lat, home.lon, home.name);
        }
      });
    }

    // Card click -> open detail subpanel
    var cards = slotEl.querySelectorAll('.fav-v2-card-item');
    for (var d = 0; d < cards.length; d++) {
      (function (card) {
        card.addEventListener('click', function (ev) {
          if (ev.target && ev.target.closest('button')) return;
          var idx = parseInt(card.getAttribute('data-fav-idx'), 10);
          if (!isNaN(idx) && places[idx]) {
            _openDetailSubpanel(places[idx]);
          }
        });
      })(cards[d]);
    }

    // Edit buttons -> open edit subpanel
    var editBtns = slotEl.querySelectorAll('.fav-edit-btn');
    for (var e = 0; e < editBtns.length; e++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-id');
          var place = null;
          for (var p = 0; p < places.length; p++) {
            if (places[p].id === id) { place = places[p]; break; }
          }
          _openEditPanel(slotEl, props, false, place || { id: id });
        });
      })(editBtns[e]);
    }

    // Delete buttons -> inline confirm
    var delBtns = slotEl.querySelectorAll('.fav-del-btn');
    for (var db = 0; db < delBtns.length; db++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-id');
          var confirm = slotEl.querySelector('[data-del-confirm="' + id + '"]');
          if (confirm) confirm.classList.add('show');
        });
      })(delBtns[db]);
    }

    // Confirm delete Yes
    var yesBtns = slotEl.querySelectorAll('.fav-v2-del-confirm-yes');
    for (var y = 0; y < yesBtns.length; y++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-del-yes');
          _deletePlace(id, function () {
            mount(slotEl, props);
            if (typeof globalShowToast === 'function') globalShowToast('\ud83d\uddd1\ufe0f Location removed.', 'info');
          });
        });
      })(yesBtns[y]);
    }

    // Confirm delete No
    var noBtns = slotEl.querySelectorAll('.fav-v2-del-confirm-no');
    for (var n = 0; n < noBtns.length; n++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-del-no');
          var confirm = slotEl.querySelector('[data-del-confirm="' + id + '"]');
          if (confirm) confirm.classList.remove('show');
        });
      })(noBtns[n]);
    }

    // Map buttons
    var mapBtns = slotEl.querySelectorAll('.fav-map-btn');
    for (var mb = 0; mb < mapBtns.length; mb++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var lat = parseFloat(btn.getAttribute('data-lat'));
          var lon = parseFloat(btn.getAttribute('data-lon'));
          var name = btn.getAttribute('data-name');
          if (!isNaN(lat) && !isNaN(lon) && window.globalOpenMapView) {
            window.globalOpenMapView(lat, lon, name);
          }
        });
      })(mapBtns[mb]);
    }

    // If no places, load from API
    if (places.length === 0 && window.API && typeof window.API.rpc === 'function') {
      _loadPlaces(function (loaded) {
        if (loaded && loaded.length) {
          mount(slotEl, props);
        }
      });
    }
  }

  function unmount() {}
  function refresh(slotEl, props) { mount(slotEl, props); }

  var FavouritesPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (places) { return _buildHtml(places || []); }
  };

  if (typeof window !== 'undefined') {
    window.FavouritesPanel = FavouritesPanel;
  }
})();
