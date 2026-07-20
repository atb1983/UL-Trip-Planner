/**
 * DiscoveryRotorWidget.mjs — dashboard rotating discovery showcase.
 * ====================================================================
 *
 * Renders a visual, image-backed hero card that cycles through the user's
 * saved locations sorted by proximity (closest first). Each slide shows
 * the location's background image (or emoji fallback), name, region,
 * distance badge, and tag chips. Auto-advances every 60 seconds; manual
 * prev/next arrows + dot indicators let the user browse at their own pace.
 *
 * Visual theme: 🧭 amber/gold "discovery" palette — distinct from the
 * ⭐ cyan/green FavouritesRotorWidget.
 *
 * Mount contract (mirrors FavouritesRotorWidget + sibling widgets):
 *   window.mountDiscoveryRotorWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountDiscoveryRotorWidget(slotEl)      → clears slot + interval
 *
 * Conventions (mirrors AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 *   - Reads data from window.FavoritePlacesRepository.getAll() (same source
 *     as DiscoveryPanel), falling back to localStorage td_favourite_places.
 */

(function () {
  'use strict';

  var ROTATE_INTERVAL_MS = 60000; // 60 seconds
  var _activeTimer = null;
  var _currentIndex = 0;
  var _mounted = false; // guarded by mount/unmount — prevents stale callbacks

  /**
   * Read saved places from the canonical sources.
   * Priority: FavoritePlacesRepository → localStorage fallback.
   * Mirrors DiscoveryPanel._readPlaces() + FavouritesPanel data source.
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
    // Fallback: localStorage cache (mirrors DiscoveryPanel).
    try {
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_favourite_places');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) places = parsed;
        }
      }
    } catch (_) { /* fall through */ }
    // Last resort: try appDataStore (FavouritesPanel data source).
    if (!places.length) {
      try {
        var store = window.appDataStore;
        if (store && typeof store.getFavourites === 'function') {
          places = store.getFavourites();
          if (!Array.isArray(places)) places = [];
        }
      } catch (_) { /* fall through */ }
    }
    return places;
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  }

  function _homeLocation() {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    try {
      var raw = window.localStorage.getItem('user_location_coords');
      if (raw) {
        var c = JSON.parse(raw);
        if (c && typeof c.lat === 'number' && typeof c.lon === 'number') return c;
      }
    } catch (_) {}
    return null;
  }

  function _haversineKm(lat1, lon1, lat2, lon2) {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180)
      * Math.sin(dLon / 2) * Math.sin(dLon / 2);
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

  /**
   * Sort places by distance from home (closest first). Places without
   * coordinates sink to the bottom. Returns a new array of {place, dist}.
   */
  function _sortByDistance(places) {
    var home = _homeLocation();
    var withDist = places.map(function (p, i) {
      var d = null;
      if (home && home.lat != null && home.lon != null
        && p && typeof p.lat === 'number' && typeof p.lon === 'number') {
        d = _haversineKm(home.lat, home.lon, p.lat, p.lon);
      }
      return { place: p, index: i, dist: d };
    });
    var haveDistances = withDist.some(function (x) { return x.dist != null; });
    if (haveDistances) {
      withDist.sort(function (a, b) {
        if (a.dist == null) return 1;
        if (b.dist == null) return -1;
        return a.dist - b.dist;
      });
    }
    return withDist;
  }

  /** Build a single slide HTML. */
  function _buildSlideHtml(entry, index, isActive) {
    var p = entry.place;
    var dist = entry.dist;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '';
    var country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var lat = (p && typeof p.lat === 'number') ? p.lat : null;
    var lon = (p && typeof p.lon === 'number') ? p.lon : null;
    var img = (p && p.image) ? String(p.image) : '';
    var thumb = _esc(_thumbForPlace(p));
    var tags = (p && Array.isArray(p.tags)) ? p.tags.slice(0, 3).filter(function (t) { return t != null && String(t).trim(); }) : [];
    var wiki = (p && p.wiki) ? String(p.wiki) : '';
    var excerpt = (p && p.excerpt) ? String(p.excerpt) : '';

    // Amber/gold gradient for no-image fallback (distinct from cyan/green fav theme).
    var bgStyle = '';
    if (img) {
      bgStyle = 'background-image:linear-gradient(180deg,rgba(0,0,0,0.1) 0%,rgba(0,0,0,0.55) 50%,rgba(0,0,0,0.85) 100%),url(' + _escAttr(img) + ');background-size:cover;background-position:center';
    } else {
      bgStyle = 'background:linear-gradient(135deg,rgba(245,158,11,0.18) 0%,rgba(251,191,36,0.12) 50%,rgba(0,0,0,0.5) 100%)';
    }

    var html = '<div class="disc-rotor-slide' + (isActive ? ' active' : '') + '"'
      + ' data-disc-rotor-index="' + index + '"'
      + ' style="' + bgStyle + '"'
      + ' role="group" aria-roledescription="slide"'
      + ' aria-label="' + _escAttr(name) + '"'
      + (isActive ? '' : ' hidden') + '>';

    // Thumb fallback overlay
    if (!img) {
      html += '<div class="disc-rotor-emoji" aria-hidden="true">' + thumb + '</div>';
    }

    html += '<div class="disc-rotor-content">'
      + '<div class="disc-rotor-name">' + _esc(name) + '</div>';

    if (loc || (lat != null && lon != null)) {
      html += '<div class="disc-rotor-loc">📍 '
        + (loc ? _esc(loc) : (Number(lat).toFixed(3) + '°, ' + Number(lon).toFixed(3) + '°'))
        + '</div>';
    }

    html += '<div class="disc-rotor-meta">';
    if (dist != null) {
      html += '<span class="disc-rotor-dist">' + dist + ' km away</span>';
    }
    if (wiki) {
      html += '<a href="' + _escAttr(wiki) + '" target="_blank" rel="noopener" class="disc-rotor-wiki" onclick="event.stopPropagation()">🌐 Wikipedia</a>';
    }
    html += '</div>';

    if (tags.length) {
      html += '<div class="disc-rotor-tags">';
      for (var j = 0; j < tags.length; j++) {
        html += '<span class="disc-rotor-chip">' + _esc(String(tags[j])) + '</span>';
      }
      html += '</div>';
    }

    if (excerpt) {
      html += '<div class="disc-rotor-excerpt">' + _esc(excerpt.slice(0, 160)) + (excerpt.length > 160 ? '…' : '') + '</div>';
    }

    html += '</div></div>';
    return html;
  }

  /** Inline CSS scoped to this widget. Amber/gold discovery palette,
   *  distinct from the cyan/green favourite rotor. All colours reference
   *  the shared design tokens via var(--token, fallback). */
  function _widgetCss() {
    return ''
    + '.disc-rotor-widget{overflow:hidden}'
    + '.disc-rotor-slides{position:relative;width:100%;height:280px;overflow:hidden;border-radius:var(--radius-lg,16px);margin-bottom:10px}'
    + '.disc-rotor-slide{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;padding:28px 24px 24px;cursor:pointer;transition:opacity 0.4s ease,transform 0.4s ease;outline-offset:-2px}'
    + '.disc-rotor-slide:focus-visible{outline:2px solid var(--warning,#f59e0b);outline-offset:2px}'
    + '.disc-rotor-slide:not(.active){opacity:0;pointer-events:none;transition:opacity 0s}'
    + '.disc-rotor-slide.active{opacity:1;pointer-events:auto}'
    + '.disc-rotor-emoji{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:64px;opacity:0.25;pointer-events:none}'
    + '.disc-rotor-content{position:relative;z-index:1;max-width:680px}'
    + '.disc-rotor-name{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:22px;color:#fff;text-shadow:0 2px 8px rgba(0,0,0,0.6);line-height:1.2;margin-bottom:6px}'
    + '.disc-rotor-loc{font-size:12px;font-weight:600;color:rgba(255,255,255,0.8);text-shadow:0 1px 4px rgba(0,0,0,0.5);margin-bottom:10px}'
    + '.disc-rotor-meta{display:flex;align-items:center;gap:12px;margin-bottom:8px;flex-wrap:wrap}'
    + '.disc-rotor-dist{font-size:10px;font-weight:700;color:rgba(255,255,255,0.85);background:rgba(245,158,11,0.22);padding:3px 10px;border-radius:20px;border:1px solid rgba(245,158,11,0.3)}'
    + '.disc-rotor-wiki{font-size:10px;font-weight:700;color:var(--warning,#f59e0b);text-decoration:none;padding:3px 10px;background:rgba(245,158,11,0.12);border-radius:20px;border:1px solid rgba(245,158,11,0.22);transition:background 0.15s}'
    + '.disc-rotor-wiki:hover{background:rgba(245,158,11,0.24)}'
    + '.disc-rotor-tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}'
    + '.disc-rotor-chip{font-size:9px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.08);padding:3px 9px;border-radius:6px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08))}'
    + '.disc-rotor-excerpt{font-size:11px;line-height:1.5;color:rgba(255,255,255,0.65);text-shadow:0 1px 3px rgba(0,0,0,0.4);max-width:520px}'
    // Empty state
    + '.disc-rotor-empty{text-align:center;padding:40px 20px 32px}'
    + '.disc-rotor-empty-ico{font-size:40px;margin-bottom:10px;opacity:0.5}'
    + '.disc-rotor-empty-title{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:16px;color:var(--text-primary,#f8fafc);margin-bottom:6px}'
    + '.disc-rotor-empty-sub{font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5;max-width:320px;margin:0 auto}'
    // Nav arrows — amber accent
    + '.disc-rotor-nav{width:28px;height:28px;border-radius:50%;border:1px solid var(--border-strong,rgba(255,255,255,0.12));background:var(--glass,rgba(15,23,42,0.55));color:var(--text-secondary,#94a3b8);font-size:16px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:all 0.15s ease}'
    + '.disc-rotor-nav:hover{background:var(--glass-strong,rgba(7,10,19,0.75));color:#fbbf24;border-color:rgba(245,158,11,0.35)}'
    // Dot indicators — amber active
    + '.disc-rotor-dots{display:flex;justify-content:center;gap:8px;padding:2px 0 6px}'
    + '.disc-rotor-dot{width:8px;height:8px;border-radius:50%;border:none;background:rgba(255,255,255,0.15);cursor:pointer;padding:0;transition:all 0.2s ease}'
    + '.disc-rotor-dot:hover{background:rgba(255,255,255,0.3)}'
    + '.disc-rotor-dot.active{background:var(--warning,#f59e0b);box-shadow:0 0 6px rgba(245,158,11,0.5);width:20px;border-radius:10px}'
    // Reduced motion
    + '@media (prefers-reduced-motion:reduce){.disc-rotor-slide{transition:none}}';
  }

  /** Build the full widget HTML — CSS + slides + nav controls + empty state. */
  function _buildHtml() {
    var places = _readPlaces();
    var sorted = _sortByDistance(places);
    var count = sorted.length;
    var css = _widgetCss();

    if (count === 0) {
      return '<style>' + css + '</style>'
        + '<div class="widget disc-rotor-widget" role="region" aria-label="Discovery locations">'
        + '<div class="w-h">'
        + '<span class="w-emoji" aria-hidden="true">🧭</span>'
        + '<span class="w-title">DISCOVER</span>'
        + '</div>'
        + '<div class="disc-rotor-empty">'
        + '<div class="disc-rotor-empty-ico">🧭</div>'
        + '<div class="disc-rotor-empty-title">No destinations yet</div>'
        + '<p class="disc-rotor-empty-sub">Save locations from the map or trip planner to explore nearby spots.</p>'
        + '</div></div>';
    }

    // Find closest distance for the hero sub-line.
    var closestDist = null;
    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].dist != null) { closestDist = sorted[i].dist; break; }
    }

    var html = '<style>' + css + '</style>'
      + '<div class="widget disc-rotor-widget" role="region" aria-label="Discovery locations">'
      + '<div class="w-h">'
      + '<span class="w-emoji" aria-hidden="true">🧭</span>'
      + '<span class="w-title">DISCOVER</span>'
      + '<span class="w-meta" id="disc-rotor-counter">1 / ' + count + '</span>';

    if (closestDist != null) {
      html += '<span class="w-meta" style="margin-left:6px;color:var(--warning,#f59e0b)">· ' + closestDist + ' km nearest</span>';
    }

    html += '<div class="widget-actions">'
      + '<button type="button" class="disc-rotor-nav disc-rotor-prev" aria-label="Previous destination" data-disc-rotor-prev>‹</button>'
      + '<button type="button" class="disc-rotor-nav disc-rotor-next" aria-label="Next destination" data-disc-rotor-next>›</button>'
      + '</div>'
      + '</div>';

    // Slides container
    html += '<div class="disc-rotor-slides" id="disc-rotor-slides">';
    for (var k = 0; k < count; k++) {
      html += _buildSlideHtml(sorted[k], k, k === 0);
    }
    html += '</div>';

    // Dot indicators
    if (count > 1) {
      html += '<div class="disc-rotor-dots" role="tablist" aria-label="Slide navigation">';
      for (var d = 0; d < count; d++) {
        html += '<button type="button" class="disc-rotor-dot' + (d === 0 ? ' active' : '') + '"'
          + ' role="tab" aria-selected="' + (d === 0 ? 'true' : 'false') + '"'
          + ' aria-label="Go to slide ' + (d + 1) + '"'
          + ' data-disc-rotor-dot="' + d + '"></button>';
      }
      html += '</div>';
    }

    html += '</div>';
    return html;
  }

  function _goToSlide(slidesContainer, index, total) {
    if (!slidesContainer) return;
    var slides = slidesContainer.querySelectorAll('.disc-rotor-slide');
    var dots = slidesContainer.parentNode
      ? slidesContainer.parentNode.querySelectorAll('.disc-rotor-dot')
      : [];
    if (!slides.length) return;

    // Clamp index
    var idx = index;
    if (idx < 0) idx = total - 1;
    if (idx >= total) idx = 0;

    // Hide all, show active
    for (var s = 0; s < slides.length; s++) {
      slides[s].hidden = (s !== idx);
      slides[s].classList.toggle('active', s === idx);
    }
    // Update dots
    for (var d = 0; d < dots.length; d++) {
      dots[d].classList.toggle('active', d === idx);
      dots[d].setAttribute('aria-selected', d === idx ? 'true' : 'false');
    }

    // Update counter
    var counter = slidesContainer.parentNode
      ? slidesContainer.parentNode.querySelector('#disc-rotor-counter')
      : null;
    if (counter) counter.textContent = (idx + 1) + ' / ' + total;

    _currentIndex = idx;
  }

  function _startAutoRotate(slidesContainer, total) {
    _stopAutoRotate();
    if (total <= 1) return;
    _activeTimer = setInterval(function () {
      _goToSlide(slidesContainer, _currentIndex + 1, total);
    }, ROTATE_INTERVAL_MS);
  }

  function _stopAutoRotate() {
    if (_activeTimer) { clearInterval(_activeTimer); _activeTimer = null; }
  }

  function mountDiscoveryRotorWidget(slotEl, props) {
    if (!slotEl) return;
    _mounted = true;
    slotEl.innerHTML = _buildHtml();

    var places = _readPlaces();
    var total = places.length;
    if (total <= 0) {
      // Still subscribe so the empty-state self-heals when the user
      // saves their first location from the map or trip planner.
      try {
        _weakSubscribe(slotEl, props);
      } catch (_) { /* best-effort */ }
      return;
    }

    var slidesContainer = slotEl.querySelector('#disc-rotor-slides');
    if (!slidesContainer) return;

    // Reset to first slide
    _currentIndex = 0;
    _goToSlide(slidesContainer, 0, total);

    // ── Prev/Next buttons ──
    var prevBtn = slotEl.querySelector('[data-disc-rotor-prev]');
    var nextBtn = slotEl.querySelector('[data-disc-rotor-next]');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        _goToSlide(slidesContainer, _currentIndex - 1, total);
        _startAutoRotate(slidesContainer, total);
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        _goToSlide(slidesContainer, _currentIndex + 1, total);
        _startAutoRotate(slidesContainer, total);
      });
    }

    // ── Dot indicators ──
    slotEl.querySelectorAll('[data-disc-rotor-dot]').forEach(function (dot) {
      dot.addEventListener('click', function () {
        var idx = parseInt(dot.getAttribute('data-disc-rotor-dot'), 10);
        if (!isNaN(idx)) {
          _goToSlide(slidesContainer, idx, total);
          _startAutoRotate(slidesContainer, total);
        }
      });
    });

    // ── Click on slide → open the Discovery panel ──
    slotEl.querySelectorAll('.disc-rotor-slide').forEach(function (slide) {
      slide.addEventListener('click', function () {
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('discovery');
          }
        } catch (_) { /* best-effort */ }
      });
      // Make slides keyboard-navigable
      if (!slide.hasAttribute('tabindex')) slide.setAttribute('tabindex', '0');
    });

    // ── Start auto-rotation ──
    _startAutoRotate(slidesContainer, total);

    // ── Subscribe to data store changes ──
    _weakSubscribe(slotEl, props);
  }

  /**
   * Best-effort subscribe to data store changes so the widget refreshes
   * when the user saves/removes locations. Guarded by _mounted flag.
   */
  function _weakSubscribe(slotEl, props) {
    try {
      var store = window.appDataStore;
      if (store && typeof store.subscribe === 'function') {
        store.subscribe(function () {
          if (!_mounted) return;
          mountDiscoveryRotorWidget(slotEl, props);
        });
      }
    } catch (_) { /* best-effort */ }
  }

  function unmountDiscoveryRotorWidget(slotEl) {
    _mounted = false;
    _stopAutoRotate();
    _currentIndex = 0;
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountDiscoveryRotorWidget = mountDiscoveryRotorWidget;
    window.unmountDiscoveryRotorWidget = unmountDiscoveryRotorWidget;
  }
})();
