/**
 * DiscoveryPanel — PR-P.3 — inspector-slot adapter for Discovery.
 * ================================================================
 *
 * Renders discovery feed into the inspector slot.
 * Reads saved places from window.FavoritePlacesRepository.getAll()
 * (same source as FavouritesPanel) and shows a condensed summary
 * with top destinations + stats. Full view shows all saved places
 * in a scrollable feed format.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /**
   * Read saved places from the canonical sources.
   * Priority: FavoritePlacesRepository → localStorage fallback.
   */
  function _readPlaces() {
    var places = [];
    if (typeof window === 'undefined') return places;
    try {
      var repo = window.FavoritePlacesRepository;
      if (repo && typeof repo.getAll === 'function') {
        var all = repo.getAll();
        if (Array.isArray(all)) places = all;
      }
    } catch (_) { /* fall through */ }
    if (places.length) return places;
    try {
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_favourite_places');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) places = parsed;
        }
      }
    } catch (_) { /* fall through */ }
    return places;
  }

  /**
   * Choose a thumb emoji for a place.
   */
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

  /**
   * Build the place card HTML for a single destination.
   */
  function _placeCardHtml(p, index) {
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '';
    var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var thumb = _thumbForPlace(p);
    var tags = (p && Array.isArray(p.tags)) ? p.tags.slice(0, 3) : [];

    var lat = (p && typeof p.lat === 'number') ? p.lat : null;
    var lon = (p && typeof p.lon === 'number') ? p.lon : null;
    var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('disc-' + index);

    var dataAttrs = ' data-disc-card="' + _esc(cardId) + '"'
      + ' data-name="' + _esc(name) + '"';
    if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
    if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

    var html = '<button type="button" class="disc-card"' + dataAttrs
      + ' style="background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.06);border-radius:10px;padding:10px;display:flex;align-items:flex-start;gap:10px;text-align:left;cursor:pointer;font-family:inherit;color:inherit;width:100%;transition:all .15s ease;margin-bottom:6px"'
      + ' aria-label="' + _esc(name) + '">'
      + '<span style="flex-shrink:0;width:36px;height:36px;border-radius:8px;background:linear-gradient(135deg,rgba(245,158,11,.18),rgba(251,191,36,.08));display:flex;align-items:center;justify-content:center;font-size:18px">' + _esc(thumb) + '</span>'
      + '<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px">'
      + '<span style="font-size:13px;font-weight:800;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(name) + '</span>';

    if (loc) {
      html += '<span style="font-size:10px;color:#94a3b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">📍 ' + _esc(loc) + '</span>';
    } else if (lat != null && lon != null) {
      html += '<span style="font-size:10px;color:#94a3b8">📍 ' + lat.toFixed(3) + '°, ' + lon.toFixed(3) + '°</span>';
    }

    if (tags.length) {
      html += '<span style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">';
      for (var j = 0; j < tags.length; j++) {
        html += '<span style="display:inline-flex;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);padding:2px 7px;border-radius:999px;font-size:9px;color:#cbd5e1">' + _esc(String(tags[j])) + '</span>';
      }
      html += '</span>';
    }

    html += '</span></button>';
    return html;
  }

  function _buildHtml(props) {
    var places = _readPlaces();
    var count = places.length;

    // ── Condensed view ──
    var html = '<div class="sheet-condensed">'
      + '<div style="padding:16px 20px 8px">'
      + '<div style="font-size:22px;margin-bottom:6px">🧭</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Discovery</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">Explore destinations and recommendations</div></div>';

    // Stats row — count + unique countries/regions
    var uniqueRegions = 0;
    var seenRegions = {};
    for (var ri = 0; ri < places.length; ri++) {
      var r = (places[ri] && places[ri].region) || (places[ri] && places[ri].country) || '';
      if (r && !seenRegions[r]) { seenRegions[r] = true; uniqueRegions++; }
    }
    html += '<div style="padding:8px 20px;display:flex;gap:8px">'
      + '<div style="flex:1;background:rgba(245,158,11,.06);border:1px solid rgba(245,158,11,.12);border-radius:8px;padding:8px;text-align:center">'
      + '<div style="font-size:18px;font-weight:800;color:#f59e0b">' + count + '</div>'
      + '<div style="font-size:9px;color:#94a3b8;font-weight:600;text-transform:uppercase;letter-spacing:.3px">Saved</div></div>'
      + '<div style="flex:1;background:rgba(16,185,129,.06);border:1px solid rgba(16,185,129,.12);border-radius:8px;padding:8px;text-align:center">'
      + '<div style="font-size:18px;font-weight:800;color:#10b981">' + uniqueRegions + '</div>'
      + '<div style="font-size:9px;color:#94a3b8;font-weight:600;text-transform:uppercase;letter-spacing:.3px">Regions</div></div>'
      + '<div style="flex:1;background:rgba(6,182,212,.06);border:1px solid rgba(6,182,212,.12);border-radius:8px;padding:8px;text-align:center">'
      + '<div style="font-size:18px;font-weight:800;color:#06b6d4">' + (count > 0 ? 'On' : '—') + '</div>'
      + '<div style="font-size:9px;color:#94a3b8;font-weight:600;text-transform:uppercase;letter-spacing:.3px">Active</div></div>'
      + '</div>';

    // Top 3 destinations
    if (count > 0) {
      html += '<div style="padding:4px 20px 8px;border-bottom:1px solid rgba(255,255,255,.06)">'
        + '<div style="font-size:10px;color:#64748b;font-weight:700;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Top Destinations</div>';
      var maxCards = Math.min(count, 3);
      for (var i = 0; i < maxCards; i++) {
        html += _placeCardHtml(places[i], i);
      }
      html += '</div>';

      if (count > 3) {
        html += '<div style="padding:6px 20px;text-align:center">'
          + '<span style="font-size:10px;color:#64748b">+ ' + (count - 3) + ' more saved locations</span></div>';
      }
    } else {
      html += '<div style="padding:28px 20px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6">'
        + '<div style="font-size:36px;margin-bottom:8px;opacity:.6">🧭</div>'
        + '<strong style="color:#f8fafc;display:block;margin-bottom:4px">No saved destinations</strong>'
        + 'Explore the map or trip planner to<br>save your first adventure spot.</div>';
    }

    html += '<button type="button" style="display:block;width:calc(100% - 40px);margin:12px 20px;'
      + 'padding:10px;border:1px solid rgba(6,182,212,.3);border-radius:8px;background:rgba(6,182,212,.08);'
      + 'color:#06b6d4;font-size:12px;font-weight:700;cursor:pointer;text-align:center" '
      + 'id="discovery-panel-open-full">Open Full Discovery</button>'
      + '</div>';

    // ── Full-only view ──
    html += '<div class="sheet-full-only">'
      + '<div style="padding:24px 20px 8px"><div style="font-size:22px;margin-bottom:6px">🧭</div>'
      + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Discovery</div>'
      + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">All destinations — expanded mode</div></div>';

    if (count > 0) {
      // Category breakdown
      var cats = {};
      for (var ci = 0; ci < places.length; ci++) {
        var c = (places[ci] && places[ci].category) || 'Other';
        cats[c] = (cats[c] || 0) + 1;
      }
      html += '<div style="padding:8px 20px;display:flex;flex-wrap:wrap;gap:4px">';
      var catKeys = Object.keys(cats);
      for (var ck = 0; ck < catKeys.length; ck++) {
        var cat = catKeys[ck];
        html += '<span style="display:inline-flex;align-items:center;gap:3px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);padding:3px 8px;border-radius:999px;font-size:9px;color:#cbd5e1;font-weight:600">'
          + _esc(cat) + ' <span style="color:#64748b">' + cats[cat] + '</span></span>';
      }
      html += '</div>';

      // All destinations feed
      html += '<div style="padding:4px 20px 12px;overflow-y:auto;max-height:400px">';
      var allCards = Math.min(count, 24);
      for (var ai = 0; ai < allCards; ai++) {
        html += _placeCardHtml(places[ai], ai);
      }
      html += '</div>';

      html += '<div style="padding:8px 20px;color:#94a3b8;font-size:11px;line-height:1.6">'
        + '<p>Click any destination to select it for trip planning. Open the Favourites panel for full search, filter, and add-new-location workflows.</p>'
        + '</div>';
    } else {
      html += '<div style="padding:12px 20px;color:#94a3b8;font-size:11px;line-height:1.6">'
        + '<p>Browse trending trails, seasonal recommendations, and weather-optimized route suggestions. '
        + 'The Discovery feed pulls live data from community trip logs and local condition reports.</p>'
        + '<p style="margin-top:6px">Use the map rail tab or favourites to save destinations for later planning.</p>'
        + '</div>';
    }
    html += '</div>';

    return html;
  }

  function mount(slotEl, props) {
    if (!slotEl) return;
    slotEl.innerHTML = _buildHtml(props);

    // Wire up destination card clicks — select the location for trip planning
    var cards = slotEl.querySelectorAll('.disc-card');
    cards.forEach(function (card) {
      card.addEventListener('click', function () {
        var name = card.dataset.name || '';
        if (name && typeof window.globalSelectLocation === 'function') {
          var lat = card.dataset.lat ? parseFloat(card.dataset.lat) : NaN;
          var lon = card.dataset.lon ? parseFloat(card.dataset.lon) : NaN;
          try {
            window.globalSelectLocation(name, isNaN(lat) ? null : lat, isNaN(lon) ? null : lon);
          } catch (err) { console.warn('[DiscoveryPanel] globalSelectLocation threw:', err); }
        }
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
            window.globalRightInspector.close();
          }
        } catch (err) { console.warn('[DiscoveryPanel] close threw:', err); }
      });
    });

    var cta = slotEl.querySelector('#discovery-panel-open-full');
    if (cta) {
      cta.addEventListener('click', function () {
        try {
          // Open favourites panel for full discovery feed
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('favourites');
          }
        } catch (err) { console.warn('[DiscoveryPanel] open-full click threw:', err); }
      });
    }
  }

  var DiscoveryPanel = {
    mount: mount,
    unmount: function() {},
    refresh: mount,
    getContent: function(props) { return _buildHtml(props); }
  };

  if (typeof window !== 'undefined') {
    window.DiscoveryPanel = DiscoveryPanel;
  }
})();
