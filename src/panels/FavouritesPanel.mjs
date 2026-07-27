/**
 * FavouritesPanel — P5.4 / P.1 PR-N — inspector-slot adapter for Saved Favourites.
 * =================================================================================
 * Full UI/UX Reskin pass following Widget Panel & UIKit design tokens:
 *   - Outfit headings (font-weight: 800) & Inter body text
 *   - Category Hero Color Gradients & Badges
 *   - Search Bar, Category Filter Chips, View Mode Toggle (Grid ⇄ Table)
 *   - Full CRUD: Add, Edit, Delete with instant DOM refresh & toast feedback
 *   - Subpanel Inspector Overlay on Card Click (globalRightInspector.openSubPanel)
 *   - Geolocation & Leaflet Map Opener (globalOpenMapView)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

var FAVOURITES_PANEL_ID = 'favourites';

(function () {
  'use strict';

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

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Count unique categories in a places array. */
  function _countCategories(places) {
    var cs = {};
    for (var i = 0; i < places.length; i++) {
      cs[places[i].category || 'Other'] = 1;
    }
    return Object.keys(cs).length;
  }

  /** Calculate Haversine distance in kilometers */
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

  /** Read saved favourite locations */
  function _readPlaces() {
    var places = [];
    try {
      if (window.FavoritePlacesRepository && typeof window.FavoritePlacesRepository.getAll === 'function') {
        places = window.FavoritePlacesRepository.getAll();
      } else if (window.appDataStore && typeof window.appDataStore.getFavourites === 'function') {
        places = window.appDataStore.getFavourites();
      }
    } catch (_) {}

    if (!Array.isArray(places) || !places.length) {
      try {
        var raw = window.localStorage && window.localStorage.getItem('td_favourite_places');
        if (raw) places = JSON.parse(raw);
      } catch (_) {}
    }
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

  function _savePlaces(places) {
    try {
      if (window.FavoritePlacesRepository && typeof window.FavoritePlacesRepository.save === 'function') {
        window.FavoritePlacesRepository.save(places);
      } else if (window.appDataStore && typeof window.appDataStore.saveFavourites === 'function') {
        window.appDataStore.saveFavourites(places);
      }
    } catch (_) {}
    try {
      if (window.localStorage) window.localStorage.setItem('td_favourite_places', JSON.stringify(places));
    } catch (_) {}
  }

  function _deletePlace(placeId) {
    var places = _readPlaces();
    var filtered = places.filter(function (p) { return p.id !== placeId; });
    _savePlaces(filtered);
    return filtered;
  }

  function _addOrUpdatePlace(placeObj) {
    var places = _readPlaces();
    var idx = -1;
    for (var i = 0; i < places.length; i++) {
      if (places[i].id === placeObj.id || places[i].name === placeObj.name) {
        idx = i; break;
      }
    }
    if (idx !== -1) {
      places[idx] = placeObj;
    } else {
      if (!placeObj.id) placeObj.id = 'fav-' + Date.now();
      places.unshift(placeObj);
    }
    _savePlaces(places);
    return places;
  }

  /** Open detail subpanel overlay */
  function _openLocationDetailSubpanel(placeObj) {
    if (!placeObj) return;
    var title = placeObj.name;
    var ico = CAT_EMOJI[placeObj.category] || '📍';

    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);">' + ico + '</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(placeObj.name) + '</div>'
      +     '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">📍 ' + _esc(placeObj.region || placeObj.category) + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;">'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + (placeObj.dist != null ? placeObj.dist + ' km' : '—') + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">From Home Base</div></div>'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:16px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + _esc(placeObj.category || 'Other') + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">Category</div></div>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);margin-bottom:18px;">'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Coordinates:</strong> ' + (placeObj.lat != null ? placeObj.lat.toFixed(4) + ', ' + placeObj.lon.toFixed(4) : 'N/A') + '</p>'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Notes:</strong> ' + _esc(placeObj.notes || 'Saved favourite spot.') + '</p>'
      + '</div>'
      + '<div style="display:flex;gap:8px;">'
      +   '<button type="button" class="btn" onclick="window.globalOpenMapView && window.globalOpenMapView(' + placeObj.lat + ', ' + placeObj.lon + ', \'' + _esc(placeObj.name) + '\')" style="flex:1;padding:10px;border-radius:8px;font-size:12px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer;">🗺️ Open on Map</button>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('fav-detail', {
        title: title,
        icon: ico,
        props: { html: detailHtml, place: placeObj }
      });
    } else {
      alert(title + '\n' + (placeObj.region || '') + '\n' + (placeObj.notes || ''));
    }
  }

  /** Build Panel HTML */
  function _buildHtml(props) {
    var places = _readPlaces();
    var home = _readHomeLocation();
    var total = places.length;

    var categories = ['All', 'Peak', 'Lake', 'Camp', 'Trail', 'Beach', 'Viewpoint'];

    var minDist = null;
    for (var i = 0; i < places.length; i++) {
      if (places[i].dist != null && (minDist == null || places[i].dist < minDist)) {
        minDist = places[i].dist;
      }
    }
    var distText = minDist != null ? (minDist + ' km') : '—';

    // ── Condensed View ──
    var html = '<div class="sheet-condensed" style="font-family:\'Inter\',sans-serif;">';
    html += '<div style="padding:18px 20px 10px;">'
      + '<div style="font-size:24px;margin-bottom:6px">⭐</div>'
      + '<div style="font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif">Saved Favourites</div>'
      + '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-top:3px">📍 ' + _esc(home.name) + ' · ' + total + ' saved locations</div>'
      + '</div>';

    // Mini Stats
    html += '<div class="mini-section" style="padding:0 20px 12px;"><div class="mini-stats" style="display:flex;gap:8px;">'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + total + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Saved</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:var(--accent,#06b6d4);font-family:\'Outfit\',sans-serif;">' + distText + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Nearest</div></div>'
      + '<div class="mini-stat" style="flex:1;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;padding:10px;text-align:center;"><div class="v" style="font-size:18px;font-weight:800;color:#f59e0b;font-family:\'Outfit\',sans-serif;">' + _countCategories(places) + '</div><div class="l" style="font-size:10px;color:var(--text-secondary,#94a3b8);">Categories</div></div>'
      + '</div></div>';

    // Featured list
    html += '<div style="padding:0 20px 10px;"><div style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">Featured Places</div>'
      + '<div style="display:flex;flex-direction:column;gap:8px;">';
    for (var k = 0; k < Math.min(places.length, 4); k++) {
      var p = places[k];
      var emoji = CAT_EMOJI[p.category] || '📍';
      html += '<div class="fav-item-clickable" data-fav-idx="' + k + '" style="display:flex;align-items:center;gap:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
        + '<div style="width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:16px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);flex-shrink:0;">' + emoji + '</div>'
        + '<div style="flex:1;min-width:0;">'
        +   '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(p.name) + '</div>'
        +   '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(p.region || 'Saved Location') + '</div>'
        + '</div>'
        + '<div style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0;">' + (p.dist != null ? p.dist + ' km' : '') + '</div>'
        + '</div>';
    }
    html += '</div></div>';

    html += '<button type="button" class="panel-open-full-btn" id="favourites-panel-open-full"><span style="font-size:15px">⛶</span> Open Favourites Gallery (' + total + ')</button>'
      + '</div>';

    // ── Full View ──
    html += '<div class="sheet-full-only" style="padding:16px 20px 24px;font-family:var(--font-inter,\'Inter\',sans-serif);">';

    // ── Empty State ── when no places are saved yet ──
    if (total === 0) {
      html += '<div class="fav-empty-state" id="fav-empty-state" style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:48px 24px;text-align:center;min-height:240px;">'
        + '<div style="width:72px;height:72px;border-radius:20px;background:linear-gradient(135deg,rgba(6,182,212,0.15),rgba(16,185,129,0.10));border:1px solid rgba(6,182,212,0.2);display:flex;align-items:center;justify-content:center;font-size:32px;margin-bottom:20px;box-shadow:0 0 32px rgba(6,182,212,0.12);">⭐</div>'
        + '<h3 style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:18px;color:var(--text-primary,#f8fafc);margin:0 0 8px;">No favourites saved yet</h3>'
        + '<p style="font-size:13px;color:var(--text-secondary,#94a3b8);max-width:340px;line-height:1.55;margin:0 0 24px;">Save trailheads, campsites, viewpoints and peaks from the map or trip planner to build your personal adventure map.</p>'
        + '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">'
        +   '<button type="button" id="fav-panel-add-btn-empty" style="padding:10px 18px;border-radius:10px;font-size:12px;font-weight:700;border:none;background:linear-gradient(135deg,#10b981,#059669);color:#fff;cursor:pointer;box-shadow:0 4px 14px rgba(16,185,129,0.35);font-family:inherit;min-height:44px;">+ Add your first location</button>'
        +   '<button type="button" id="fav-panel-open-map-empty" style="padding:10px 18px;border-radius:10px;font-size:12px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer;font-family:inherit;min-height:44px;">🗺️ Explore Map</button>'
        + '</div>'
        + '</div>';
      html += '<div id="fav-add-section-wrapper" style="display:none;margin-bottom:16px;border:1px solid rgba(16,185,129,0.18);border-radius:12px;overflow:hidden;">'
        + '<div id="fav-add-section" style="margin-bottom:16px;border:1px solid rgba(16,185,129,0.18);border-radius:12px;overflow:hidden;">'
        +   '<button type="button" id="fav-add-toggle" style="width:100%;padding:11px 16px;background:rgba(16,185,129,0.06);border:none;color:var(--success,#10b981);font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:8px;font-family:inherit;transition:background 0.15s;" onmouseover="this.style.background=\'rgba(16,185,129,0.12)\'" onmouseout="this.style.background=\'rgba(16,185,129,0.06)\'">'
        +     '<span id="fav-add-toggle-ico" style="font-size:15px;transition:transform 0.2s;">+</span> Add New Location'
        +   '</button>'
        +   '<div id="fav-add-body" style="display:none;padding:14px 16px 16px;">'
        +     '<div id="fav-add-loc-slot"></div>'
        +     '<div id="fav-add-preview" style="display:none;margin-top:14px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;">'
        +       '<div style="display:flex;gap:12px;">'
        +         '<div id="fav-add-preview-img" style="width:80px;height:80px;border-radius:10px;background:rgba(255,255,255,0.04);flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:28px;background-size:cover;background-position:center;">📍</div>'
        +         '<div style="flex:1;min-width:0;">'
        +           '<div id="fav-add-preview-name" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">—</div>'
        +           '<div id="fav-add-preview-dist" style="font-size:11px;color:var(--accent,#06b6d4);font-weight:700;margin-bottom:6px;"></div>'
        +           '<div id="fav-add-preview-excerpt" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-line-orient:vertical;overflow:hidden;"></div>'
        +           '<a id="fav-add-preview-wiki" href="#" target="_blank" rel="noopener" style="display:none;font-size:10.5px;color:var(--accent,#06b6d4);font-weight:700;text-decoration:none;margin-top:6px;">🌐 Wikipedia →</a>'
        +         '</div>'
        +       '</div>'
        +       '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">'
        +         '<button type="button" id="fav-add-preview-save" style="padding:8px 14px;border-radius:8px;font-size:11px;font-weight:700;border:none;background:linear-gradient(135deg,#10b981,#059669);color:#fff;cursor:pointer;font-family:inherit;min-height:44px;">⭐ Save to Favourites</button>'
        +         '<button type="button" id="fav-add-preview-map" style="padding:8px 14px;border-radius:8px;font-size:11px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer;font-family:inherit;min-height:44px;">🗺️ View on Map</button>'
        +         '<button type="button" id="fav-add-preview-copy" style="padding:8px 14px;border-radius:8px;font-size:11px;font-weight:700;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;font-family:inherit;min-height:44px;">📋 Copy Coords</button>'
        +       '</div>'
        +     '</div>'
        +   '</div>'
        + '</div>'
        + '</div>';
      html += '</div>';
      return html;
    }

    // ── Dashboard Hero Banner ── useful glance info above search ──
    html += '<div class="fav-hero-banner" style="background:linear-gradient(135deg,rgba(6,182,212,0.06),rgba(16,185,129,0.04));border:1px solid rgba(6,182,212,0.14);border-radius:12px;padding:14px 16px;margin-bottom:16px;display:flex;align-items:center;gap:14px;">'
      + '<div style="width:44px;height:44px;border-radius:12px;background:linear-gradient(135deg,rgba(6,182,212,0.18),rgba(16,185,129,0.10));display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;box-shadow:0 0 20px rgba(6,182,212,0.15);">⭐</div>'
      + '<div style="flex:1;min-width:0;">'
      +   '<div style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">Your Favourite Locations</div>'
      +   '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:11px;color:var(--text-secondary,#94a3b8);">'
      +     '<span>📍 <strong style="color:var(--text-primary,#f8fafc);">' + total + '</strong> saved</span>'
      +     '<span>📐 <strong style="color:var(--accent,#06b6d4);">' + distText + '</strong> nearest</span>'
      +     '<span>🏷️ <strong style="color:#f59e0b;">' + _countCategories(places) + '</strong> categories</span>'
      +   '</div>'
      + '</div>'
      + '<div style="font-size:11px;color:var(--text-tertiary,#64748b);text-align:right;flex-shrink:0;line-height:1.5;border-left:1px solid rgba(255,255,255,0.06);padding-left:14px;">'
      +   '<div style="font-size:9px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px;">Home Base</div>'
      +   '<div style="color:var(--text-secondary,#94a3b8);font-weight:700;font-size:12px;">' + _esc(home.name) + '</div>'
      + '</div>'
      + '</div>';

    // ── Add Location Section (collapsible, uses canonical V1 LocationInput) ──
    html += '<div id="fav-add-section" style="margin-bottom:16px;border:1px solid rgba(16,185,129,0.18);border-radius:12px;overflow:hidden;">'
      + '<button type="button" id="fav-add-toggle" style="width:100%;padding:11px 16px;background:rgba(16,185,129,0.06);border:none;color:var(--success,#10b981);font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:8px;font-family:inherit;transition:background 0.15s;" onmouseover="this.style.background=\'rgba(16,185,129,0.12)\'" onmouseout="this.style.background=\'rgba(16,185,129,0.06)\'">'
      +   '<span id="fav-add-toggle-ico" style="font-size:15px;transition:transform 0.2s;">+</span> Add New Location'
      + '</button>'
      + '<div id="fav-add-body" style="display:none;padding:14px 16px 16px;">'
      // LocationInput slot — filled by mount() on first open
      +   '<div id="fav-add-loc-slot"></div>'
      // Preview card — hidden until the user validates a location
      +   '<div id="fav-add-preview" style="display:none;margin-top:14px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:12px;padding:14px;">'
      +     '<div style="display:flex;gap:12px;">'
      +       '<div id="fav-add-preview-img" style="width:80px;height:80px;border-radius:10px;background:rgba(255,255,255,0.04);flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:28px;background-size:cover;background-position:center;">📍</div>'
      +       '<div style="flex:1;min-width:0;">'
      +         '<div id="fav-add-preview-name" style="font-family:\'Outfit\',sans-serif;font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);margin-bottom:4px;">—</div>'
      +         '<div id="fav-add-preview-dist" style="font-size:11px;color:var(--accent,#06b6d4);font-weight:700;margin-bottom:6px;"></div>'
      +         '<div id="fav-add-preview-excerpt" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;"></div>'
      +         '<a id="fav-add-preview-wiki" href="#" target="_blank" rel="noopener" style="display:none;font-size:10.5px;color:var(--accent,#06b6d4);font-weight:700;text-decoration:none;margin-top:6px;">🌐 Wikipedia →</a>'
      +       '</div>'
      +     '</div>'
      +     '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;">'
      +       '<button type="button" id="fav-add-preview-save" style="padding:8px 14px;border-radius:8px;font-size:11px;font-weight:700;border:none;background:linear-gradient(135deg,#10b981,#059669);color:#fff;cursor:pointer;font-family:inherit;min-height:44px;">⭐ Save to Favourites</button>'
      +       '<button type="button" id="fav-add-preview-map" style="padding:8px 14px;border-radius:8px;font-size:11px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer;font-family:inherit;min-height:44px;">🗺️ View on Map</button>'
      +       '<button type="button" id="fav-add-preview-copy" style="padding:8px 14px;border-radius:8px;font-size:11px;font-weight:700;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;font-family:inherit;min-height:44px;">📋 Copy Coords</button>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '</div>';

    // Single-Row Controls Toolbar (Search, Grid/Table View & Add Location on 1 row)
    html += '<div style="display:flex;align-items:center;gap:8px;margin-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));padding-bottom:12px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;">'
      +   '<div style="position:relative;flex:1;min-width:180px;">'
      +     '<span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);font-size:13px;color:var(--text-tertiary,#64748b);">🔍</span>'
      +     '<input type="text" id="fav-panel-search" placeholder="Search saved locations…" class="search-input-canonical" />'
      +   '</div>'
      +   '<div style="display:flex;gap:6px;align-items:center;flex-shrink:0;white-space:nowrap;">'
      +     '<button type="button" class="btn fav-view-btn active" id="fav-btn-grid" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);cursor:pointer;white-space:nowrap;font-family:inherit;">🧩 Grid</button>'
      +     '<button type="button" class="btn fav-view-btn" id="fav-btn-table" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:600;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.04));color:var(--text-secondary,#94a3b8);cursor:pointer;white-space:nowrap;font-family:inherit;">📋 Table</button>'
      +     '<button type="button" class="btn" id="fav-panel-add-btn" style="padding:6px 12px;border-radius:var(--radius-sm,8px);font-size:11px;font-weight:700;border:1px solid rgba(16,185,129,0.3);background:rgba(16,185,129,0.15);color:var(--success,#10b981);cursor:pointer;white-space:nowrap;font-family:inherit;">+ Add Location</button>'
      +   '</div>'
      + '</div>';

    // Horizontal Category Filter Chips (Placed horizontally without wrapping, max-width max-content)
    html += '<div id="fav-cat-chips" style="display:flex;gap:6px;margin-bottom:16px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:4px;align-items:center;">'
      + '<button type="button" class="chip fav-cat-btn active" data-cat="all" style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid rgba(6,182,212,0.4);background:rgba(6,182,212,0.18);color:var(--accent,#06b6d4);font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">All Categories (' + total + ')</button>';
    for (var c = 1; c < categories.length; c++) {
      html += '<button type="button" class="chip fav-cat-btn" data-cat="' + categories[c] + '" style="padding:5px 12px;border-radius:var(--radius-full,20px);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:var(--surface-card,rgba(255,255,255,0.03));color:var(--text-secondary,#94a3b8);font-size:11px;font-weight:600;cursor:pointer;white-space:nowrap;flex:0 0 auto;width:auto;max-width:max-content;font-family:inherit;">' + (CAT_EMOJI[categories[c]] || '') + ' ' + categories[c] + '</button>';
    }
    html += '</div>';

    // Grid View Container
    html += '<div id="fav-view-grid-container" style="display:grid;grid-template-columns:repeat(auto-fill, minmax(260px, 1fr));gap:12px;">';
    for (var m = 0; m < places.length; m++) {
      var item = places[m];
      var ico = CAT_EMOJI[item.category] || '📍';
      var bgGrad = CAT_HERO[item.category] || CAT_HERO['Other'];
      html += '<div class="fav-card-item fav-item-clickable" data-fav-idx="' + m + '" data-cat="' + item.category + '" style="background:var(--surface-card,rgba(255,255,255,0.03));border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:var(--radius-md,12px);padding:14px;display:flex;flex-direction:column;justify-content:space-between;cursor:pointer;transition:all 0.15s;position:relative;overflow:hidden;" onmouseover="this.style.borderColor=\'rgba(6,182,212,0.4)\'" onmouseout="this.style.borderColor=\'var(--border-mockup,rgba(255,255,255,0.08))\'">'
        + '<div style="position:absolute;top:0;left:0;right:0;height:4px;background:' + bgGrad + ';"></div>'
        + '<div>'
        +   '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;">'
        +     '<div style="width:36px;height:36px;border-radius:var(--radius-sm,10px);display:flex;align-items:center;justify-content:center;font-size:18px;background:rgba(255,255,255,0.05);">' + ico + '</div>'
        +     '<div style="flex:1;min-width:0;">'
        +       '<div style="font-family:var(--font-outfit,\'Outfit\',sans-serif);font-weight:800;font-size:14px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(item.name) + '</div>'
        +       '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);">' + _esc(item.region || item.category) + '</div>'
        +     '</div>'
        +   '</div>'
        +   (item.notes ? '<div style="font-size:11px;color:var(--text-secondary,#94a3b8);margin-bottom:10px;line-height:1.4;font-family:var(--font-inter,sans-serif);">' + _esc(item.notes) + '</div>' : '')
        + '</div>'
        + '<div style="display:flex;align-items:center;justify-content:space-between;padding-top:10px;border-top:1px solid var(--border-mockup,rgba(255,255,255,0.05));font-size:11px;">'
        +   '<span style="color:var(--accent,#06b6d4);font-weight:700;">' + (item.dist != null ? '📍 ' + item.dist + ' km' : '') + '</span>'
        +   '<div style="display:flex;gap:4px;">'
        +     '<button type="button" class="btn fav-map-btn" data-lat="' + item.lat + '" data-lon="' + item.lon + '" data-name="' + _esc(item.name) + '" style="padding:4px 8px;border-radius:var(--radius-sm,6px);font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);cursor:pointer;font-family:inherit;">🗺️ Map</button>'
        +     '<button type="button" class="btn fav-del-btn" data-id="' + item.id + '" data-name="' + _esc(item.name) + '" style="padding:4px 8px;border-radius:var(--radius-sm,6px);font-size:10px;font-weight:700;border:1px solid rgba(239,68,68,0.3);background:rgba(239,68,68,0.1);color:var(--danger,#ef4444);cursor:pointer;font-family:inherit;">🗑️ Delete</button>'
        +   '</div>'
        + '</div>'
        + '</div>';
    }
    html += '</div>';

    // Log Table View Container (hidden by default)
    html += '<div id="fav-view-table-container" style="display:none;width:100%;overflow-x:auto;">'
      + '<table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">'
      + '<thead style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));color:var(--text-secondary,#94a3b8);font-size:11px;text-transform:uppercase;">'
      + '<tr><th style="padding:10px;">Category</th><th style="padding:10px;">Name</th><th style="padding:10px;">Region</th><th style="padding:10px;">Distance</th><th style="padding:10px;text-align:right;">Actions</th></tr>'
      + '</thead>'
      + '<tbody>';
    for (var t = 0; t < places.length; t++) {
      var tr = places[t];
      html += '<tr class="fav-card-item fav-item-clickable" data-fav-idx="' + t + '" data-cat="' + tr.category + '" style="border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.04));cursor:pointer;">'
        + '<td style="padding:10px;font-weight:700;color:var(--accent,#06b6d4);">' + (CAT_EMOJI[tr.category] || '📍') + ' ' + _esc(tr.category) + '</td>'
        + '<td style="padding:10px;font-weight:700;color:var(--text-primary,#f8fafc);font-family:var(--font-outfit,\'Outfit\',sans-serif);">' + _esc(tr.name) + '</td>'
        + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + _esc(tr.region || '—') + '</td>'
        + '<td style="padding:10px;color:var(--text-secondary,#94a3b8);">' + (tr.dist != null ? tr.dist + ' km' : '—') + '</td>'
        + '<td style="padding:10px;text-align:right;"><button type="button" class="btn fav-map-btn" data-lat="' + tr.lat + '" data-lon="' + tr.lon + '" data-name="' + _esc(tr.name) + '" style="padding:4px 8px;border-radius:var(--radius-sm,6px);font-size:10px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.1);color:var(--accent,#06b6d4);font-family:inherit;">Inspect</button></td>'
        + '</tr>';
    }
    html += '</tbody></table></div>';

    html += '</div>';
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    var places = _readPlaces();
    slotEl.innerHTML = _buildHtml(props);

    var cta = slotEl.querySelector('#favourites-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Wire Search Filter
    var searchInput = slotEl.querySelector('#fav-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var q = searchInput.value.toLowerCase().trim();
        var cards = slotEl.querySelectorAll('.fav-card-item');
        for (var i = 0; i < cards.length; i++) {
          var txt = cards[i].textContent.toLowerCase();
          cards[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
        }
      });
    }

    // Wire Category filter chips
    var catBtns = slotEl.querySelectorAll('.fav-cat-btn');
    for (var c = 0; c < catBtns.length; c++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var k = 0; k < catBtns.length; k++) {
            catBtns[k].style.background = 'rgba(255,255,255,0.03)';
            catBtns[k].style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
            catBtns[k].style.color = 'var(--text-secondary,#94a3b8)';
          }
          btn.style.background = 'rgba(6,182,212,0.18)';
          btn.style.borderColor = 'rgba(6,182,212,0.4)';
          btn.style.color = 'var(--accent,#06b6d4)';

          var cat = btn.getAttribute('data-cat');
          var cards = slotEl.querySelectorAll('.fav-card-item');
          for (var i = 0; i < cards.length; i++) {
            var itemCat = cards[i].getAttribute('data-cat');
            cards[i].style.display = (cat === 'all' || itemCat === cat) ? '' : 'none';
          }
        });
      })(catBtns[c]);
    }

    // Wire Grid ⇄ Table View Toggle
    var btnGrid = slotEl.querySelector('#fav-btn-grid');
    var btnTable = slotEl.querySelector('#fav-btn-table');
    var gridContainer = slotEl.querySelector('#fav-view-grid-container');
    var tableContainer = slotEl.querySelector('#fav-view-table-container');

    if (btnGrid && btnTable && gridContainer && tableContainer) {
      btnGrid.addEventListener('click', function () {
        gridContainer.style.display = 'grid';
        tableContainer.style.display = 'none';
        btnGrid.style.background = 'rgba(6,182,212,0.18)';
        btnGrid.style.borderColor = 'rgba(6,182,212,0.4)';
        btnGrid.style.color = 'var(--accent,#06b6d4)';
        btnTable.style.background = 'rgba(255,255,255,0.04)';
        btnTable.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
        btnTable.style.color = 'var(--text-secondary,#94a3b8)';
      });
      btnTable.addEventListener('click', function () {
        gridContainer.style.display = 'none';
        tableContainer.style.display = 'block';
        btnTable.style.background = 'rgba(6,182,212,0.18)';
        btnTable.style.borderColor = 'rgba(6,182,212,0.4)';
        btnTable.style.color = 'var(--accent,#06b6d4)';
        btnGrid.style.background = 'rgba(255,255,255,0.04)';
        btnGrid.style.borderColor = 'var(--border-mockup,rgba(255,255,255,0.08))';
        btnGrid.style.color = 'var(--text-secondary,#94a3b8)';
      });
    }

    // ── Add Location Section wiring ──────────────────────────────────
    // Opens the collapsible Add Location section + lazy-initialises the
    // canonical V1 LocationInput on first open. On validation, enriches
    // the resolved location with Wikipedia summary + thumbnail, calculates
    // Haversine distance from home base, and shows a preview card with
    // Save / View on Map / Copy Coords actions.
    var _addLocWired = false;
    var _pendingAddPlace = null;  // { name, lat, lon, wiki, image, dist }

    function _openAddSection() {
      var body = slotEl.querySelector('#fav-add-body');
      var toggle = slotEl.querySelector('#fav-add-toggle');
      var ico = slotEl.querySelector('#fav-add-toggle-ico');
      if (!body || !toggle) return;
      var isOpen = body.style.display !== 'none';
      if (isOpen) {
        body.style.display = 'none';
        if (ico) ico.textContent = '+';
        return;
      }
      body.style.display = 'block';
      if (ico) ico.textContent = '−';
      // Lazy-init LocationInput on first open
      if (!_addLocWired) {
        _addLocWired = true;
        var locSlot = slotEl.querySelector('#fav-add-loc-slot');
        if (locSlot && typeof globalGetLocationInputHtml === 'function') {
          locSlot.innerHTML = globalGetLocationInputHtml({
            prefix: 'fav-add',
            placeholder: 'Enter city or coordinates…',
            btnLabel: 'VALIDATE'
          });
          if (typeof globalInitLocationComponent === 'function') {
            globalInitLocationComponent('fav-add', function (res) {
              if (!res || !res.name) return;
              var lat = Number(res.lat);
              var lon = Number(res.lon);
              var name = res.name;
              if (isNaN(lat) || isNaN(lon)) return;

              // Calculate distance from home base
              var home = _readHomeLocation();
              var dist = _haversine(home.lat, home.lon, lat, lon);
              var distStr = dist != null ? '📍 ' + dist + ' km from ' + _esc(home.name) : '';

              // Stash pending place
              _pendingAddPlace = { name: name, lat: lat, lon: lon, wiki: null, image: null, dist: dist };

              // Populate preview card immediately (name + distance)
              var preview = slotEl.querySelector('#fav-add-preview');
              var previewName = slotEl.querySelector('#fav-add-preview-name');
              var previewDist = slotEl.querySelector('#fav-add-preview-dist');
              var previewImg = slotEl.querySelector('#fav-add-preview-img');
              var previewExcerpt = slotEl.querySelector('#fav-add-preview-excerpt');
              if (preview) preview.style.display = 'block';
              if (previewName) previewName.textContent = name;
              if (previewDist) previewDist.textContent = distStr;
              if (previewImg) { previewImg.style.backgroundImage = ''; previewImg.textContent = '📍'; }
              if (previewExcerpt) previewExcerpt.textContent = 'Loading Wikipedia summary…';

              // Async: fetch Wikipedia summary + thumbnail
              if (window.WikiService && typeof window.WikiService.getSummary === 'function') {
                window.WikiService.getSummary(name).then(function (wikiRes) {
                  // Guard: input may have been cleared or a new validation fired
                  if (!_pendingAddPlace || _pendingAddPlace.name !== name) return;
                  if (wikiRes) {
                    _pendingAddPlace.wiki = wikiRes.url || '';
                    _pendingAddPlace.image = wikiRes.thumbnail || '';
                    if (previewExcerpt) {
                      previewExcerpt.textContent = wikiRes.summary
                        ? wikiRes.summary.slice(0, 320).replace(/\n/g, ' ') + '…'
                        : '';
                    }
                    if (previewImg && wikiRes.thumbnail) {
                      previewImg.style.backgroundImage = 'url(' + wikiRes.thumbnail + ')';
                      previewImg.textContent = '';
                    }
                    var wikiLink = slotEl.querySelector('#fav-add-preview-wiki');
                    if (wikiLink && wikiRes && wikiRes.url) {
                      wikiLink.href = wikiRes.url;
                      wikiLink.style.display = 'inline-block';
                    } else if (wikiLink) {
                      wikiLink.style.display = 'none';
                    }
                  } else {
                    if (previewExcerpt) previewExcerpt.textContent = '';
                  }
                }).catch(function () {
                  if (previewExcerpt) previewExcerpt.textContent = '';
                });
              }
            });
          }
        }
      }
    }

    // Wire toolbar "+ Add Location" button → toggle the add section
    var addBtn = slotEl.querySelector('#fav-panel-add-btn');
    if (addBtn) {
      addBtn.addEventListener('click', _openAddSection);
    }

    // Wire empty state "+ Add your first location" → show add section + open it
    var addBtnEmpty = slotEl.querySelector('#fav-panel-add-btn-empty');
    if (addBtnEmpty) {
      addBtnEmpty.addEventListener('click', function () {
        var emptyState = slotEl.querySelector('#fav-empty-state');
        var addWrapper = slotEl.querySelector('#fav-add-section-wrapper');
        if (emptyState) emptyState.style.display = 'none';
        if (addWrapper) {
          addWrapper.style.display = 'block';
          _openAddSection();
        }
      });
    }

    // Wire Add Section toggle header
    var addToggle = slotEl.querySelector('#fav-add-toggle');
    if (addToggle) {
      addToggle.addEventListener('click', _openAddSection);
    }

    // Wire Preview Card: Save to Favourites
    var saveBtn = slotEl.querySelector('#fav-add-preview-save');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        if (!_pendingAddPlace) return;
        var newPlace = {
          id: 'fav-' + Date.now(),
          name: _pendingAddPlace.name,
          region: '',
          lat: _pendingAddPlace.lat,
          lon: _pendingAddPlace.lon,
          category: 'Other',
          wiki: _pendingAddPlace.wiki || '',
          image: _pendingAddPlace.image || '',
          notes: _pendingAddPlace.dist != null ? (_pendingAddPlace.dist + ' km from home') : ''
        };
        var savedName = _pendingAddPlace.name;
        _addOrUpdatePlace(newPlace);
        _pendingAddPlace = null;
        // Clear the LocationInput
        var input = slotEl.querySelector('#fav-add-in');
        if (input) {
          input.value = '';
          input.dataset.validated = 'false';
          input.dataset.lat = '';
          input.dataset.lon = '';
          input.dataset.resolvedName = '';
          if (typeof input.syncComponentUI === 'function') input.syncComponentUI();
        }
        var preview = slotEl.querySelector('#fav-add-preview');
        if (preview) preview.style.display = 'none';
        mount(slotEl, props);
        if (typeof globalShowToast === 'function') {
          globalShowToast('⭐ Saved "' + savedName + '" to favourites', 'success');
        }
      });
    }

    // Wire Preview Card: View on Map
    var mapBtn = slotEl.querySelector('#fav-add-preview-map');
    if (mapBtn) {
      mapBtn.addEventListener('click', function () {
        if (!_pendingAddPlace) return;
        if (typeof window.globalOpenMapView === 'function') {
          window.globalOpenMapView(_pendingAddPlace.lat, _pendingAddPlace.lon, _pendingAddPlace.name);
        }
      });
    }

    // Wire Preview Card: Copy Coords
    var copyBtn = slotEl.querySelector('#fav-add-preview-copy');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        if (!_pendingAddPlace) return;
        var text = _pendingAddPlace.lat.toFixed(4) + ', ' + _pendingAddPlace.lon.toFixed(4);
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
              if (typeof globalShowToast === 'function') globalShowToast('📋 Coordinates copied: ' + text, 'success');
            });
          } else {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            if (typeof globalShowToast === 'function') globalShowToast('📋 Coordinates copied: ' + text, 'success');
          }
        } catch (_) { /* best-effort */ }
      });
    }

    // Wire Empty State Explore Map Button
    var mapBtnEmpty = slotEl.querySelector('#fav-panel-open-map-empty');
    if (mapBtnEmpty) {
      mapBtnEmpty.addEventListener('click', function () {
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('map');
          } else if (typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('map');
          }
        } catch (_) { /* best-effort */ }
      });
    }

    // Wire Card Click -> Select Location / Subpanel Inspector
    var itemClickables = slotEl.querySelectorAll('.fav-item-clickable');
    for (var ci = 0; ci < itemClickables.length; ci++) {
      (function (card) {
        card.addEventListener('click', function (ev) {
          if (ev.target && ev.target.closest('button')) return;
          var idx = parseInt(card.getAttribute('data-fav-idx'), 10);
          if (!isNaN(idx) && places[idx]) {
            _openLocationDetailSubpanel(places[idx]);
          }
        });
      })(itemClickables[ci]);
    }

    // Wire Map Opener buttons
    var mapBtns = slotEl.querySelectorAll('.fav-map-btn');
    for (var b = 0; b < mapBtns.length; b++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var lat = parseFloat(btn.getAttribute('data-lat'));
          var lon = parseFloat(btn.getAttribute('data-lon'));
          var name = btn.getAttribute('data-name');
          if (typeof window !== 'undefined' && window.globalOpenMapView && !isNaN(lat) && !isNaN(lon)) {
            window.globalOpenMapView(lat, lon, name);
          }
        });
      })(mapBtns[b]);
    }

    // Wire Delete Place buttons
    var delBtns = slotEl.querySelectorAll('.fav-del-btn');
    for (var d = 0; d < delBtns.length; d++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-id');
          var name = btn.getAttribute('data-name');
          if (confirm('Permanently delete "' + name + '" from saved locations?')) {
            _deletePlace(id);
            mount(slotEl, props);
          }
        });
      })(delBtns[d]);
    }
  }

  function unmount() {}
  function refresh(slotEl, props) { mount(slotEl, props); }

  var FavouritesPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.FavouritesPanel = FavouritesPanel;
  }
})();
