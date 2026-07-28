/**
 * DiscoveryPanel — P5.4 / P.3 PR-N — full-screen destination explorer.
 * =========================================================================
 * Full UI/UX Reskin pass following Widget Panel & UIKit design tokens:
 *   - Outfit headings (font-weight: 800) & Inter body text
 *   - Category Hero Color Gradients & Badges
 *   - Search Bar, Radius Filter Select, Category Filter Chips, View Mode Toggle (Grid ⇄ Table)
 *   - Save / Unsave to Favourites flow with instant repository persistence
 *   - Subpanel Inspector Overlay on Card Click (globalRightInspector.openSubPanel)
 *   - Leaflet Map Opener (globalOpenMapView) & Plan Trip (globalOpenTripDesigner)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

var DISCOVERY_PANEL_ID = 'dp-discovery';

(function () {
  'use strict';

  var CAT_EMOJI = {
    'Peak': '⛰️', 'Lake': '🌊', 'Camp': '⛺', 'Trail': '🥾',
    'Beach': '🏖️', 'Viewpoint': '🔭', 'Desert': '🏜️', 'Other': '📍'
  };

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

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** URL-safe escape (no & → &amp; to avoid breaking query params in CSS url()) */
  function _escUrl(s) {
    return String(s || '').replace(/'/g, '\\\'').replace(/\\/g, '\\\\');
  }

  function _countSaved(places) {
    var count = 0;
    for (var i = 0; i < places.length; i++) {
      if (places[i].saved) count++;
    }
    return count;
  }

  function _avgRating(places) {
    var ratings = [];
    for (var i = 0; i < places.length; i++) {
      var r = places[i].rating;
      if (r != null) {
        var m = (String(r).match(/[\d.]+/) || [])[0];
        if (m) ratings.push(parseFloat(m));
      }
    }
    if (!ratings.length) return '—';
    return (ratings.reduce(function (a, b) { return a + b; }, 0) / ratings.length).toFixed(1);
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
      if (window.globalLocationStore && typeof window.globalLocationStore.getHomeLocation === 'function') {
        var loc = window.globalLocationStore.getHomeLocation();
        if (loc) {
          home.name = loc.name || home.name;
          if (loc.coords) { home.lat = loc.coords.lat; home.lon = loc.coords.lon; }
        }
      }
    } catch (_) {}
    return home;
  }

  /** Read Discovery destination places */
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

    if (!Array.isArray(places) || !places.length) {
      places = [];
    }

    var home = _readHomeLocation();
    for (var i = 0; i < places.length; i++) {
      var p = places[i];
      if (!p.category) p.category = 'Trail';
      if (home.lat != null && home.lon != null && p.lat != null && p.lon != null) {
        p.dist = _haversine(home.lat, home.lon, p.lat, p.lon);
      }
    }
    return places;
  }

  function _toggleSavePlace(placeId) {
    var places = _readPlaces();
    for (var i = 0; i < places.length; i++) {
      if (places[i].id === placeId) {
        places[i].saved = !places[i].saved;
        break;
      }
    }
    try {
      if (window.FavoritePlacesRepository && typeof window.FavoritePlacesRepository.save === 'function') {
        window.FavoritePlacesRepository.save(places);
      } else if (window.localStorage) {
        window.localStorage.setItem('td_favourite_places', JSON.stringify(places));
      }
    } catch (_) {}
    return places;
  }

  // ── CSS Injection ───────────────────────────────────────────────────
  var _cssInjected = false;
  function _injectCss() {
    if (_cssInjected) return;
    _cssInjected = true;
    var style = document.createElement('style');
    style.id = 'disc-v2-css';
    style.textContent =
      '/* ── Discovery Panel v2 — injected CSS (mockup aligned) ── */' +
      '.disc-root { font-family: \'Inter\', -apple-system, BlinkMacSystemFont, sans-serif; -webkit-font-smoothing: antialiased; }' +
      '.disc-condensed { padding: 0; }' +
      '.disc-condensed-header { padding: 18px 20px 10px; }' +
      '.disc-condensed-title { font-size: 15px; font-weight: 800; color: var(--text-primary, #f8fafc); font-family: \'Outfit\', sans-serif; }' +
      '.disc-condensed-sub { font-size: 11px; color: var(--text-secondary, #94a3b8); margin-top: 3px; }' +
      '.disc-mini-stats { display: flex; gap: 8px; padding: 0 20px 12px; }' +
      '.disc-mini-stat { flex: 1; background: rgba(255,255,255,0.03); border: 1px solid var(--border-mockup, rgba(255,255,255,0.06)); border-radius: 10px; padding: 10px; text-align: center; }' +
      '.disc-mini-stat .v { font-size: 18px; font-weight: 800; color: var(--text-primary, #f8fafc); font-family: \'Outfit\', sans-serif; }' +
      '.disc-mini-stat .l { font-size: 10px; color: var(--text-secondary, #94a3b8); }' +
      '.disc-full { padding: 16px 20px 24px; }' +
      '.disc-header { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 18px; gap: 16px; flex-wrap: wrap; }' +
      '.disc-header-title { font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 26px; letter-spacing: -0.2px; color: var(--text-primary, #f8fafc); }' +
      '.disc-header-sub { color: var(--text-secondary, #94a3b8); font-size: 12px; margin-top: 2px; }' +
      '.disc-header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; flex: 1; min-width: 260px; }' +
      '.disc-hero { background: linear-gradient(135deg, rgba(6,182,212,0.06), rgba(16,185,129,0.04)); border: 1px solid rgba(6,182,212,0.14); border-radius: 12px; padding: 14px 16px; display: flex; align-items: center; gap: 14px; flex: 1; min-width: 260px; }' +
      '.disc-hero-ico { width: 50px; height: 50px; border-radius: 14px; background: linear-gradient(135deg, rgba(6,182,212,0.18), rgba(16,185,129,0.10)); display: flex; align-items: center; justify-content: center; font-size: 24px; flex-shrink: 0; box-shadow: 0 0 24px rgba(6,182,212,0.15); }' +
      '.disc-hero-body { flex: 1; min-width: 0; }' +
      '.disc-hero-title { font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 16px; color: var(--text-primary, #f8fafc); margin-bottom: 4px; }' +
      '.disc-hero-stats { display: flex; gap: 14px; flex-wrap: wrap; font-size: 11px; color: var(--text-secondary, #94a3b8); }' +
      '.disc-hero-home { font-size: 11px; color: var(--text-tertiary, #64748b); text-align: right; flex-shrink: 0; line-height: 1.5; border-left: 1px solid rgba(255,255,255,0.06); padding-left: 14px; }' +
      '.disc-toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; flex-wrap: wrap; }' +
      '.disc-search-wrap { position: relative; flex: 1; min-width: 160px; }' +
      '.disc-search-ico { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 13px; color: var(--text-tertiary, #64748b); }' +
      '.disc-search-input { width: 100%; padding: 9px 12px 9px 34px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.10); border-radius: var(--radius-sm, 8px); color: var(--text-primary, #f8fafc); font-size: 13px; font-family: inherit; outline: none; transition: border-color 0.15s ease, box-shadow 0.15s ease; }' +
      '.disc-search-input:focus { border-color: rgba(6,182,212,0.55); box-shadow: 0 0 0 3px rgba(6,182,212,0.12); }' +
      '.disc-search-input::placeholder { color: var(--text-tertiary, #64748b); }' +
      '.disc-radius-select { height: 36px; padding: 0 12px; border-radius: var(--radius-sm, 8px); border: 1px solid rgba(255,255,255,0.10); background: rgba(255,255,255,0.04); color: var(--text-secondary, #94a3b8); font-weight: 700; font-size: 11px; cursor: pointer; font-family: inherit; outline: none; transition: border-color 0.15s ease, color 0.15s ease; }' +
      '.disc-radius-select:hover { color: var(--text-primary, #f8fafc); border-color: rgba(255,255,255,0.20); }' +
      '.disc-view-toggle { display: inline-flex; align-items: center; gap: 4px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.10); border-radius: var(--radius-sm, 8px); padding: 4px; }' +
      '.disc-view-chip { height: 32px; padding: 0 12px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: var(--text-secondary, #94a3b8); font-weight: 800; font-size: 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.15s ease; font-family: inherit; }' +
      '.disc-view-chip:hover { color: var(--text-primary, #f8fafc); }' +
      '.disc-view-chip.active { background: rgba(6,182,212,0.12); color: var(--accent, #06b6d4); border-color: rgba(6,182,212,0.35); }' +
      '.disc-cat-chips { display: flex; gap: 6px; margin-bottom: 16px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: none; -webkit-overflow-scrolling: touch; }' +
      '.disc-cat-chip { padding: 5px 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.10); background: rgba(255,255,255,0.03); color: var(--text-secondary, #94a3b8); font-weight: 700; font-size: 11px; cursor: pointer; white-space: nowrap; transition: all 0.15s ease; font-family: inherit; flex-shrink: 0; }' +
      '.disc-cat-chip.active { border-color: rgba(6,182,212,0.45); background: rgba(6,182,212,0.10); color: var(--accent, #06b6d4); }' +
      '.disc-cat-chip:hover:not(.active) { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.25); color: var(--text-primary, #f8fafc); }' +
      /* Grid cards */
      '.disc-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }' +
      '@media (max-width: 1100px) { .disc-grid { grid-template-columns: repeat(2, 1fr); } }' +
      '@media (max-width: 700px) { .disc-grid { grid-template-columns: 1fr; } }' +
      // Card base styles from shared _panel-primitives.css (.panel-card, .panel-card-hero, etc.)
      '.disc-card-rating { font-size: 12px; font-weight: 800; color: var(--warning, #f59e0b); }' +
      // Buttons + icon buttons from shared _panel-primitives.css (.panel-btn-sm, .panel-icon-btn-sm, .panel-icon-btn-sm.saved)
      /* Table view */
      '.disc-table-wrap { width: 100%; overflow-x: auto; }' +
      '.disc-table { width: 100%; border-collapse: collapse; font-size: 13px; }' +
      '.disc-table th { text-align: left; padding: 12px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 10px; color: var(--text-secondary, #94a3b8); text-transform: uppercase; letter-spacing: 0.7px; font-weight: 800; }' +
      '.disc-table td { padding: 12px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); vertical-align: middle; }' +
      '.disc-table tbody tr { transition: background 0.15s ease; }' +
      '.disc-table tbody tr:hover td { background: rgba(255,255,255,0.02); }' +
      '.disc-table-thumb { width: 44px; height: 44px; border-radius: 10px; background-size: cover; background-position: center; border: 1px solid rgba(255,255,255,0.10); display: inline-block; vertical-align: middle; margin-right: 12px; background-color: rgba(255,255,255,0.04); }' +
      '.disc-table-name { font-weight: 700; font-size: 13px; color: var(--text-primary, #f8fafc); }' +
      '.disc-table-meta { font-size: 11px; color: var(--text-secondary, #94a3b8); margin-top: 2px; }' +
      '.disc-table-dist { font-family: \'Outfit\', sans-serif; font-weight: 800; font-size: 13px; color: var(--accent, #06b6d4); }' +
      '.disc-table-rating { font-size: 12px; color: var(--warning, #f59e0b); font-weight: 800; }' +
      '.disc-table-cat { font-size: 11px; color: var(--text-secondary, #94a3b8); }' +
      // Empty state from shared _panel-primitives.css (.panel-empty, .panel-empty-ico, etc.)
      '';
    document.head.appendChild(style);
  }

  // ── Build functions ──────────────────────────────────────────────────

  function _buildHero(places) {
    var total = places.length;
    var savedCount = _countSaved(places);
    var avg = _avgRating(places);

    return '<div class="disc-hero">' +
      '<div class="disc-hero-ico" aria-hidden="true">🧭</div>' +
      '<div class="disc-hero-body">' +
        '<div class="disc-hero-title">Discovery Feed</div>' +
        '<div class="disc-hero-stats">' +
          '<span>🧭 <strong style="color:var(--text-primary,#f8fafc)">' + total + '</strong> discovered</span>' +
          '<span>⭐ <strong style="color:var(--warning,#f59e0b)">' + savedCount + '</strong> saved</span>' +
          '<span>★ <strong style="color:var(--accent,#06b6d4)">' + avg + '</strong> avg</span>' +
        '</div>' +
      '</div>' +
      '<div class="disc-hero-home">' +
        '<div style="font-size:9px;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:2px">Scan Radius</div>' +
        '<b>50 km</b>' +
      '</div>' +
      '</div>';
  }

  /** Open detail subpanel overlay */
  function _openDiscoveryDetailSubpanel(placeObj) {
    if (!placeObj) return;
    var title = placeObj.name;
    var ico = CAT_EMOJI[placeObj.category] || '🧭';

    var detailHtml = '<div style="padding:20px;font-family:\'Inter\',sans-serif;color:var(--text-primary,#f8fafc);">'
      + '<div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08));">'
      +   '<div style="width:48px;height:48px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.3);">' + ico + '</div>'
      +   '<div>'
      +     '<div style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);">' + _esc(placeObj.name) + '</div>'
      +     '<div style="font-size:12px;color:var(--accent,#06b6d4);font-weight:700;margin-top:2px;">📍 ' + _esc(placeObj.region || placeObj.category) + '</div>'
      +   '</div>'
      + '</div>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:16px;">'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:16px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;">' + (placeObj.dist != null ? placeObj.dist + ' km' : '—') + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">Distance</div></div>'
      +   '<div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.06);border-radius:10px;padding:10px;text-align:center;"><div style="font-size:16px;font-weight:800;color:#10b981;font-family:\'Outfit\',sans-serif;">' + (placeObj.rating || '—') + '</div><div style="font-size:10px;color:var(--text-secondary,#94a3b8);">User Rating</div></div>'
      + '</div>'
      + '<div style="display:flex;flex-direction:column;gap:12px;line-height:1.6;font-size:13px;color:var(--text-secondary,#94a3b8);margin-bottom:18px;">'
      +   '<p><strong style="color:var(--text-primary,#f8fafc)">Description:</strong> ' + _esc(placeObj.desc || 'Premier wilderness destination for ultralight trekking.') + '</p>'
      + '</div>'
      + '<div style="display:flex;gap:8px;">'
      +   '<button type="button" id="disc-subpanel-map-btn" data-lat="' + placeObj.lat + '" data-lon="' + placeObj.lon + '" data-name="' + _esc(placeObj.name) + '" style="flex:1;padding:10px;border-radius:8px;font-size:12px;font-weight:700;border:1px solid rgba(6,182,212,0.3);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer;">🗺️ Open on Map</button>'
      + '</div>'
      + '</div>';

    if (typeof window !== 'undefined' && window.globalRightInspector && typeof window.globalRightInspector.openSubPanel === 'function') {
      window.globalRightInspector.openSubPanel('disc-detail', {
        title: title,
        icon: ico,
        props: { html: detailHtml, place: placeObj }
      });

      // Wire subpanel map button after DOM settles (same pattern as FavouritesPanel)
      setTimeout(function () {
        var mapBtn = document.querySelector('#disc-detail #disc-subpanel-map-btn') ||
                     document.querySelector('[data-subpanel="disc-detail"] #disc-subpanel-map-btn');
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
    } else if (typeof globalShowToast === 'function') {
      globalShowToast('🔍 ' + title + ': ' + (placeObj.region || placeObj.category || ''), 'info');
    }
  }

  function _buildGridCard(p, idx) {
    var ico = CAT_EMOJI[p.category] || '🧭';

    // Image section
    var imgHtml;
    if (p.image && p.image.indexOf('http') === 0) {
      imgHtml = '<div class="panel-card-hero" style="background-image:url(\'' + _escUrl(p.image) + '\')">';
    } else {
      imgHtml = '<div class="panel-card-hero panel-card-hero-fallback">' + ico + '</div>';
    }
    imgHtml +=
      '<div class="panel-card-badge panel-card-badge--cat">' + ico + ' ' + _esc(p.category || 'Other') + '</div>' +
      (p.dist != null ? '<div class="panel-card-badge--dist">📍 ' + p.dist + ' km</div>' : '') +
      '</div>';

    return '<div class="panel-card disc-card-item disc-item-clickable" data-disc-idx="' + idx + '" data-cat="' + (p.category || 'Other') + '" data-dist="' + (p.dist || 999) + '" tabindex="0" role="button" aria-label="Inspect ' + _esc(p.name) + '">' +
      imgHtml +
      '<div class="panel-card-body">' +
        '<div class="panel-card-name">' + _esc(p.name) + '</div>' +
        '<div class="panel-card-region">' + _esc(p.region || p.category || 'Saved Location') + '</div>' +
        (p.desc ? '<div class="panel-card-notes">' + _esc(p.desc) + '</div>' : '') +
      '</div>' +
      '<div class="panel-card-footer">' +
        '<div class="panel-card-actions">' +
          '<button class="panel-icon-btn-sm disc-save-btn' + (p.saved ? ' saved' : '') + '" data-id="' + p.id + '" aria-label="' + (p.saved ? 'Unsave' : 'Save') + '" type="button">' + (p.saved ? '★' : '☆') + '</button>' +
          '<button class="panel-icon-btn-sm disc-map-btn" data-lat="' + p.lat + '" data-lon="' + p.lon + '" data-name="' + _esc(p.name) + '" aria-label="Open map" type="button">🗺️</button>' +
        '</div>' +
        (p.rating ? '<div class="disc-card-rating">★ ' + p.rating + '</div>' : '') +
      '</div>' +
      '</div>';
  }

  function _buildTableRow(p, idx) {
    var ico = CAT_EMOJI[p.category] || '🧭';
    var thumbStyle = (p.image && p.image.indexOf('http') === 0)
      ? ' style="background-image:url(\'' + _escUrl(p.image) + '\')"'
      : ' style="background:linear-gradient(135deg,rgba(6,182,212,0.12),rgba(59,130,246,0.06));display:inline-flex;align-items:center;justify-content:center;font-size:18px"';
    var thumbContent = (p.image && p.image.indexOf('http') === 0) ? '' : ico;

    return '<tr class="disc-card-item disc-item-clickable" data-disc-idx="' + idx + '" data-cat="' + (p.category || 'Other') + '" data-dist="' + (p.dist || 999) + '">' +
      '<td><div style="width:20px;height:20px;border-radius:6px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.10);display:grid;place-items:center;font-size:10px;cursor:grab;color:var(--text-tertiary,#64748b)">⋮⋮</div></td>' +
      '<td><div style="display:flex;align-items:center;">' +
        '<span class="disc-table-thumb"' + thumbStyle + '>' + thumbContent + '</span>' +
        '<div><div class="disc-table-name">' + _esc(p.name) + '</div><div class="disc-table-meta">' + _esc((p.desc || '').slice(0, 60)) + '</div></div>' +
      '</div></td>' +
      '<td><span class="disc-table-cat">' + ico + ' ' + _esc(p.category || 'Other') + '</span></td>' +
      '<td><span class="disc-table-cat">' + _esc(p.region || '—') + '</span></td>' +
      '<td><div class="disc-table-dist">' + (p.dist != null ? p.dist + ' km' : '—') + '</div></td>' +
      '<td><div class="disc-table-rating">' + (p.rating ? '★ ' + p.rating : '—') + '</div></td>' +
      '<td>' +
        '<div class="panel-card-actions">' +
          '<button class="panel-icon-btn-sm disc-save-btn' + (p.saved ? ' saved' : '') + '" data-id="' + p.id + '" aria-label="' + (p.saved ? 'Unsave' : 'Save') + '" type="button">' + (p.saved ? '★' : '☆') + '</button>' +
          '<button class="panel-icon-btn-sm disc-map-btn" data-lat="' + p.lat + '" data-lon="' + p.lon + '" data-name="' + _esc(p.name) + '" aria-label="Open map" type="button">🗺️</button>' +
        '</div>' +
      '</td>' +
      '</tr>';
  }

  function _buildEmptyState() {
    return '<div class="panel-empty" id="disc-empty-state">' +
      '<div class="panel-empty-ico">🧭</div>' +
      '<h3 class="panel-empty-title">No discoveries yet</h3>' +
      '<p class="panel-empty-desc">Save locations from the map or trip planner to build your personal discovery feed. Discover peaks, lakes, campsites and more.</p>' +
      '</div>';
  }

  function _buildHtml(props) {
    _injectCss();
    var places = _readPlaces();
    var home = _readHomeLocation();
    var total = places.length;

    var categories = ['All', 'Peak', 'Lake', 'Camp', 'Trail', 'Beach', 'Viewpoint'];
    var radii = [{ val: 'all', label: 'All Radius' }, { val: '10', label: '< 10 km' }, { val: '30', label: '< 30 km' }, { val: '50', label: '< 50 km' }, { val: '100', label: '< 100 km' }];

    // ── Condensed View ──
    var html = '<div class="disc-root">' +
      '<div class="sheet-condensed">' +
      '<div class="disc-condensed">' +
      '<div class="disc-condensed-header">' +
        '<div style="font-size:24px;margin-bottom:6px">🧭</div>' +
        '<div class="disc-condensed-title">Destination Discovery</div>' +
        '<div class="disc-condensed-sub">Explore wilderness spots near ' + _esc(home.name) + '</div>' +
      '</div>' +
      '<div class="disc-mini-stats">' +
        '<div class="disc-mini-stat"><div class="v">' + total + '</div><div class="l">Discovered</div></div>' +
        '<div class="disc-mini-stat"><div class="v" style="color:var(--accent,#06b6d4)">' + _countSaved(places) + '</div><div class="l">Saved</div></div>' +
        '<div class="disc-mini-stat"><div class="v" style="color:#10b981">' + _avgRating(places) + '★</div><div class="l">Avg Rating</div></div>' +
      '</div>';

    // Featured Discovery list
    html += '<div style="padding:0 20px 10px;"><div style="font-size:11px;font-weight:700;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px;">Curated Spots</div>'
      + '<div style="display:flex;flex-direction:column;gap:8px;">';
    for (var k = 0; k < Math.min(places.length, 4); k++) {
      var p = places[k];
      var emoji = CAT_EMOJI[p.category] || '🧭';
      html += '<div class="disc-item-clickable" data-disc-idx="' + k + '" style="display:flex;align-items:center;gap:12px;padding:8px 10px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.06));border-radius:10px;cursor:pointer;transition:all 0.15s;">'
        + '<div style="width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:16px;background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);flex-shrink:0;">' + emoji + '</div>'
        + '<div style="flex:1;min-width:0;">'
        +   '<div style="font-size:12px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:\'Outfit\',sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(p.name) + '</div>'
        +   '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + _esc(p.region || p.category) + '</div>'
        + '</div>'
        + '<div style="font-size:10px;font-weight:700;color:var(--accent,#06b6d4);flex-shrink:0;">' + (p.dist != null ? p.dist + ' km' : '') + '</div>'
        + '</div>';
    }
    html += '</div></div>';

    html += '<button type="button" class="panel-open-full-btn" id="discovery-panel-open-full"><span style="font-size:15px">⛶</span> Explore Discovery Feed</button>'
      + '</div>' + // close .disc-condensed
      '</div>' + // close .sheet-condensed

      // ── Full View ──
      '<div class="sheet-full-only">' +
      '<div class="disc-full">';

    if (total === 0) {
      html += _buildEmptyState();
    } else {
      // Page header: title on left, hero + view toggle on right
      html += '<div class="disc-header">' +
        '<div>' +
          '<div class="disc-header-title">Destination Discovery</div>' +
          '<div class="disc-header-sub">🧭 Explore wilderness spots near ' + _esc(home.name) + '</div>' +
        '</div>' +
        '<div class="disc-header-actions">' +
          _buildHero(places) +
          '<div class="disc-view-toggle" role="group" aria-label="View mode">' +
            '<button class="disc-view-chip active" id="disc-btn-grid" data-view="grid" type="button">▦ Grid</button>' +
            '<button class="disc-view-chip" id="disc-btn-table" data-view="table" type="button">☰ Table</button>' +
          '</div>' +
        '</div>' +
      '</div>';

      // Toolbar: search + radius select (no view toggle — moved to header)
      html += '<div class="disc-toolbar">' +
        '<div class="disc-search-wrap">' +
          '<span class="disc-search-ico" aria-hidden="true">🔍</span>' +
          '<input class="disc-search-input" type="text" id="disc-panel-search" placeholder="Search discovery feed by location, peak, lake…" aria-label="Search discovery feed">' +
        '</div>' +
        '<select class="disc-radius-select" id="disc-radius-select" aria-label="Search radius">';
      for (var r = 0; r < radii.length; r++) {
        html += '<option value="' + radii[r].val + '">' + radii[r].label + '</option>';
      }
      html += '</select>' +
      '</div>';

      // Category chips
      html += '<div class="disc-cat-chips" id="disc-cat-chips" role="group" aria-label="Category filter">' +
        '<button class="disc-cat-chip active" data-cat="all" type="button">All (' + total + ')</button>';
      for (var c = 1; c < categories.length; c++) {
        html += '<button class="disc-cat-chip" data-cat="' + categories[c] + '" type="button">' + (CAT_EMOJI[categories[c]] || '') + ' ' + categories[c] + '</button>';
      }
      html += '</div>';

      // Grid View
      html += '<div id="disc-view-grid-container" class="disc-grid">';
      for (var m = 0; m < places.length; m++) {
        html += _buildGridCard(places[m], m);
      }
      html += '</div>';

      // Table View (hidden by default)
      html += '<div id="disc-view-table-container" class="disc-table-wrap" style="display:none;">' +
        '<table class="disc-table">' +
        '<thead><tr>' +
          '<th style="width:44px">#</th><th>Spot</th><th>Category</th><th>Region</th><th style="width:110px">Distance</th><th style="width:110px">Rating</th><th style="width:160px">Actions</th>' +
        '</tr></thead><tbody>';
      for (var t = 0; t < places.length; t++) {
        html += _buildTableRow(places[t], t);
      }
      html += '</tbody></table></div>';
    }

    html += '</div>' + // close .disc-full
      '</div>' + // close .sheet-full-only
      '</div>'; // close .disc-root
    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    var places = _readPlaces();
    slotEl.innerHTML = _buildHtml(props);

    var cta = slotEl.querySelector('#discovery-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        var wrapper = slotEl.closest ? slotEl.closest('.rail-sheet-wrapper') : null;
        if (wrapper) wrapper.classList.add('fullscreen');
      });
    }

    // Search filter
    var searchInput = slotEl.querySelector('#disc-panel-search');
    if (searchInput) {
      searchInput.addEventListener('input', function () {
        var q = searchInput.value.toLowerCase().trim();
        var cards = slotEl.querySelectorAll('.disc-card-item');
        for (var i = 0; i < cards.length; i++) {
          var txt = cards[i].textContent.toLowerCase();
          cards[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
        }
      });
    }

    // Category filter chips (CSS class based)
    var catBtns = slotEl.querySelectorAll('.disc-cat-chip');
    for (var c = 0; c < catBtns.length; c++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          for (var k = 0; k < catBtns.length; k++) {
            catBtns[k].classList.remove('active');
          }
          btn.classList.add('active');

          var cat = btn.getAttribute('data-cat');
          var cards = slotEl.querySelectorAll('.disc-card-item');
          for (var i = 0; i < cards.length; i++) {
            var itemCat = cards[i].getAttribute('data-cat');
            cards[i].style.display = (cat === 'all' || itemCat === cat) ? '' : 'none';
          }
        });
      })(catBtns[c]);
    }

    // Radius select filter
    var radSelect = slotEl.querySelector('#disc-radius-select');
    if (radSelect) {
      radSelect.addEventListener('change', function () {
        var val = radSelect.value;
        var maxDist = val === 'all' ? 99999 : parseFloat(val);
        var cards = slotEl.querySelectorAll('.disc-card-item');
        for (var i = 0; i < cards.length; i++) {
          var dist = parseFloat(cards[i].getAttribute('data-dist')) || 0;
          cards[i].style.display = (dist <= maxDist) ? '' : 'none';
        }
      });
    }

    // Grid ⇄ Table View Toggle (CSS class based)
    var viewChips = slotEl.querySelectorAll('.disc-view-chip');
    var gridContainer = slotEl.querySelector('#disc-view-grid-container');
    var tableContainer = slotEl.querySelector('#disc-view-table-container');

    for (var v = 0; v < viewChips.length; v++) {
      (function (chip) {
        chip.addEventListener('click', function () {
          for (var k = 0; k < viewChips.length; k++) {
            viewChips[k].classList.remove('active');
          }
          chip.classList.add('active');
          var view = chip.getAttribute('data-view');
          if (gridContainer) gridContainer.style.display = view === 'grid' ? 'grid' : 'none';
          if (tableContainer) tableContainer.style.display = view === 'table' ? 'block' : 'none';
        });
      })(viewChips[v]);
    }

    // Card Click -> Open Subpanel Inspector
    var cards = slotEl.querySelectorAll('.disc-item-clickable');
    for (var d = 0; d < cards.length; d++) {
      (function (card) {
        card.addEventListener('click', function (ev) {
          if (ev.target && ev.target.closest('button')) return;
          var idx = parseInt(card.getAttribute('data-disc-idx'), 10);
          if (!isNaN(idx) && places[idx]) {
            _openDiscoveryDetailSubpanel(places[idx]);
          }
        });
      })(cards[d]);
    }

    // Save / Unsave button click
    var saveBtns = slotEl.querySelectorAll('.disc-save-btn');
    for (var s = 0; s < saveBtns.length; s++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var id = btn.getAttribute('data-id');
          _toggleSavePlace(id);
          mount(slotEl, props);
        });
      })(saveBtns[s]);
    }

    // Map buttons click
    var mapBtns = slotEl.querySelectorAll('.disc-map-btn');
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

    // ── Update sidebar badge with current discovery count ──
    if (typeof window !== 'undefined' && typeof window.globalUpdateSidebarBadge === 'function') {
      window.globalUpdateSidebarBadge('discovery', places.length);
    }

  }

  function unmount() {}
  function refresh(slotEl, props) { mount(slotEl, props); }

  var DiscoveryPanel = {
    mount: mount,
    unmount: unmount,
    refresh: refresh,
    getContent: function (props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.DiscoveryPanel = DiscoveryPanel;
  }
})();
