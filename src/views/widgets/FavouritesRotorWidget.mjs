/**
 * FavouritesRotorWidget.mjs — dashboard rotating favourites showcase.
 * ====================================================================
 *
 * Renders a visual, image-backed hero card that cycles through the user's
 * saved favourite locations. Each slide shows the location's background
 * image (or emoji fallback), name, region, distance badge, and tag chips.
 * Auto-advances every 60 seconds; manual prev/next arrows + dot indicators
 * let the user browse at their own pace.
 *
 * Mount contract (mirrors SponsorWidget + sibling widgets):
 *   window.mountFavouritesRotorWidget(slotEl, props) → fills slot.innerHTML
 *   window.unmountFavouritesRotorWidget(slotEl)      → clears slot + interval
 *
 * Conventions (mirrors AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 *   - Reads data from window.appDataStore.getFavourites().
 */

(function () {
  'use strict';

  var ROTATE_INTERVAL_MS = 60000; // 60 seconds
  var _activeTimer = null;
  var _currentIndex = 0;
  var _mounted = false; // guarded by mount/unmount — prevents stale callbacks

  function _reattachWam(slotEl) {
    try {
      if (typeof window === 'undefined' || !window.widgetActionMenu ||
          typeof window.widgetActionMenu.attach !== 'function') return;
      if (slotEl.querySelector('.wam-trigger')) return;
      slotEl.removeAttribute('data-wam-wired');
      var widgetName = slotEl.getAttribute('data-widget');
      window.widgetActionMenu.attach(slotEl, widgetName, null, slotEl.id || null);
    } catch (_) {}
  }

  function _readPlaces() {
    if (typeof window === 'undefined') return [];
    try {
      var store = window.appDataStore;
      if (store && typeof store.getFavourites === 'function') {
        return store.getFavourites();
      }
    } catch (_) { /* fall through */ }
    return [];
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _favRotorEscAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  }

  function _homeLocation() {
    if (typeof window === 'undefined' || !window.globalLocationStore) return null;
    try { return window.globalLocationStore.getHomeLocationFlat(); } catch (_) { return null; }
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
    if (p && p.icon) return String(p.icon).slice(0, 2);
    return '📍';
  }

  /** Build a single slide HTML. */
  function _buildSlideHtml(p, index, isActive) {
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

    var home = _homeLocation();
    var dist = home && lat != null && lon != null ? _haversineKm(home.lat, home.lon, lat, lon) : null;

    var bgStyle = '';
    if (img) {
      bgStyle = 'background-image:linear-gradient(180deg,rgba(0,0,0,0.1) 0%,rgba(0,0,0,0.55) 50%,rgba(0,0,0,0.85) 100%),url(' + _favRotorEscAttr(img) + ');background-size:cover;background-position:center';
    } else {
      bgStyle = 'background:linear-gradient(135deg,rgba(6,182,212,0.18) 0%,rgba(16,185,129,0.12) 50%,rgba(0,0,0,0.5) 100%)';
    }

    var html = '<div class="fav-rotor-slide' + (isActive ? ' active' : '') + '"'
      + ' data-fav-rotor-index="' + index + '"'
      + ' style="' + bgStyle + '"'
      + ' role="group" aria-roledescription="slide"'
      + ' aria-label="' + _favRotorEscAttr(name) + '"'
      + (isActive ? '' : ' hidden') + '>';

    // Thumb fallback overlay
    if (!img) {
      html += '<div class="fav-rotor-emoji" aria-hidden="true">' + thumb + '</div>';
    }

    html += '<div class="fav-rotor-content">'
      + '<div class="fav-rotor-name">' + _esc(name) + '</div>';

    if (loc || (lat != null && lon != null)) {
      html += '<div class="fav-rotor-loc">📍 '
        + (loc ? _esc(loc) : (Number(lat).toFixed(3) + '°, ' + Number(lon).toFixed(3) + '°'))
        + '</div>';
    }

    html += '<div class="fav-rotor-meta">';
    if (dist != null) {
      html += '<span class="fav-rotor-dist">' + dist + ' km from home</span>';
    }
    if (wiki) {
      html += '<a href="' + _favRotorEscAttr(wiki) + '" target="_blank" rel="noopener" class="fav-rotor-wiki" onclick="event.stopPropagation()">🌐 Wikipedia</a>';
    }
    html += '</div>';

    if (tags.length) {
      html += '<div class="fav-rotor-tags">';
      for (var j = 0; j < tags.length; j++) {
        html += '<span class="fav-rotor-chip">' + _esc(String(tags[j])) + '</span>';
      }
      html += '</div>';
    }

    if (excerpt) {
      html += '<div class="fav-rotor-excerpt">' + _esc(excerpt.slice(0, 160)) + (excerpt.length > 160 ? '…' : '') + '</div>';
    }

    html += '</div></div>';
    return html;
  }

  /** Inline CSS scoped to this widget. Injected once per mount alongside
   *  the widget HTML so layout/skin rules never drift from the markup
   *  that uses them (per AGENTS.md §Separation of Concerns exception for
   *  GAS include-pipeline sources). All colours reference the shared design
   *  tokens via var(--token, fallback). */
  function _widgetCss() {
    return ''
    + '.fav-rotor-widget{overflow:hidden}'
    + '.fav-rotor-slides{position:relative;width:100%;height:150px;overflow:hidden;border-radius:var(--radius,12px);margin-bottom:6px}'
    + '.fav-rotor-slide{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;padding:14px 14px 12px;cursor:pointer;transition:opacity 0.4s ease,transform 0.4s ease;outline-offset:-2px}'
    + '.fav-rotor-slide:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.fav-rotor-slide:not(.active){opacity:0;pointer-events:none;transition:opacity 0s}'
    + '.fav-rotor-slide.active{opacity:1;pointer-events:auto}'
    + '.fav-rotor-emoji{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:40px;opacity:0.25;pointer-events:none}'
    + '.fav-rotor-content{position:relative;z-index:1}'
    + '.fav-rotor-name{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:15px;color:#fff;text-shadow:0 2px 6px rgba(0,0,0,0.6);line-height:1.2;margin-bottom:3px}'
    + '.fav-rotor-loc{font-size:10px;font-weight:600;color:rgba(255,255,255,0.8);text-shadow:0 1px 4px rgba(0,0,0,0.5);margin-bottom:6px}'
    + '.fav-rotor-meta{display:flex;align-items:center;gap:12px;margin-bottom:8px;flex-wrap:wrap}'
    + '.fav-rotor-dist{font-size:10px;font-weight:700;color:rgba(255,255,255,0.75);background:rgba(0,0,0,0.35);padding:3px 10px;border-radius:20px;border:1px solid rgba(255,255,255,0.15)}'
    + '.fav-rotor-wiki{font-size:10px;font-weight:700;color:var(--accent,#06b6d4);text-decoration:none;padding:3px 10px;background:rgba(6,182,212,0.15);border-radius:20px;border:1px solid rgba(6,182,212,0.25);transition:background 0.15s}'
    + '.fav-rotor-wiki:hover{background:rgba(6,182,212,0.28)}'
    + '.fav-rotor-tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}'
    + '.fav-rotor-chip{font-size:9px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.08);padding:3px 9px;border-radius:6px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08))}'
    + '.fav-rotor-excerpt{font-size:10px;line-height:1.4;color:rgba(255,255,255,0.65);text-shadow:0 1px 3px rgba(0,0,0,0.4)}'
    // Empty state
    + '.fav-rotor-empty{text-align:center;padding:40px 20px 32px}'
    + '.fav-rotor-empty-ico{font-size:40px;margin-bottom:10px;opacity:0.5}'
    + '.fav-rotor-empty-title{font-family:\'Outfit\',sans-serif;font-weight:800;font-size:16px;color:var(--text-primary,#f8fafc);margin-bottom:6px}'
    + '.fav-rotor-empty-sub{font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5;max-width:320px;margin:0 auto}'
    // CTA button
    + '.fav-rotor-cta{display:block;width:100%;text-align:center;padding:8px 0;margin-top:4px;font-size:10.5px;font-weight:700;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.10);border:1px solid rgba(6,182,212,0.2);border-radius:8px;cursor:pointer;font-family:inherit;transition:all 0.15s ease}'
    + '.fav-rotor-cta:hover{background:rgba(6,182,212,0.20);border-color:rgba(6,182,212,0.35)}'
    + '.fav-rotor-cta-empty{margin-top:14px}'
    // Nav arrows — overlay the slide area, vertically centered left/right.
    + '.fav-rotor-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:28px;height:28px;border-radius:50%;border:1px solid var(--border-strong,rgba(255,255,255,0.12));background:var(--glass,rgba(15,23,42,0.55));color:var(--text-secondary,#94a3b8);font-size:16px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:all 0.15s ease;backdrop-filter:blur(4px)}'
    + '.fav-rotor-nav:hover{background:var(--glass-strong,rgba(7,10,19,0.75));color:var(--text-primary,#f8fafc);border-color:rgba(255,255,255,0.22)}'
    + '.fav-rotor-prev{left:6px}'
    + '.fav-rotor-next{right:6px}'
    // Dot indicators
    + '.fav-rotor-dots{display:flex;justify-content:center;gap:8px;padding:2px 0 6px}'
    + '.fav-rotor-dot{width:8px;height:8px;border-radius:50%;border:none;background:rgba(255,255,255,0.15);cursor:pointer;padding:0;transition:all 0.2s ease}'
    + '.fav-rotor-dot:hover{background:rgba(255,255,255,0.3)}'
    + '.fav-rotor-dot.active{background:var(--accent,#06b6d4);box-shadow:0 0 6px rgba(6,182,212,0.5);width:20px;border-radius:10px}'
    // Reduced motion
    + '@media (prefers-reduced-motion:reduce){.fav-rotor-slide,.fav-rotor-nav{transition:none}}'
    // Mini-preview: visible only when the widget is collapsed by the dashboard
    // widget-state system. Gives users context (route count) without the full rotor.
    + '.fav-rotor-mini-preview{display:none;gap:8px;padding:4px 2px 6px}'
    + '[data-widget-state="mini"] .fav-rotor-mini-preview{display:flex!important}';
  }

  /** Build the full widget HTML — CSS + slides + nav controls + empty state. */
  function _buildHtml() {
    var places = _readPlaces();
    var count = places.length;
    var css = _widgetCss();

    if (count === 0) {
      return '<style>' + css + '</style>'
        + window.BaseWidget.container(
            window.BaseWidget.header('⭐', 'FAVOURITES', null, { i18nKey: 'widget.title.favourites' }) +
            '<div class="widget-mini-preview fav-rotor-mini-preview" id="fav-rotor-mini-preview">' +
              '<span style="font-size:16px;" aria-hidden="true">⭐</span>' +
              '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);">No favourites yet</span>' +
            '</div>' +
            '<div class="fav-rotor-empty">'
            + '<div class="fav-rotor-empty-ico">⭐</div>'
            + '<div class="fav-rotor-empty-title">No favourites yet</div>'
            + '<p class="fav-rotor-empty-sub">Save locations from the map or trip planner to see them here.</p>'
            + '<button type="button" class="fav-rotor-cta fav-rotor-cta-empty" id="fav-rotor-empty-cta">Open Favourites Panel</button>'
            + '</div>',
            'fav-rotor-widget'
          );
    }

    var headerHtml = window.BaseWidget.header('⭐', 'FAVOURITES', null, {
      metaHtml: '<span class="w-meta" id="fav-rotor-counter">1 / ' + count + '</span>',
      i18nKey: 'widget.title.favourites'
    });

    var html = '<style>' + css + '</style>';

    // Slides container
    var slidesHtml = '<div class="fav-rotor-slides" id="fav-rotor-slides">';
    // Arrows only make sense with 2+ slides — same gate as the dots below.
    if (count > 1) {
      slidesHtml += '<button type="button" class="fav-rotor-nav fav-rotor-prev" aria-label="Previous favourite" data-fav-rotor-prev>‹</button>';
    }
    for (var k = 0; k < count; k++) {
      slidesHtml += _buildSlideHtml(places[k], k, k === 0);
    }
    if (count > 1) {
      slidesHtml += '<button type="button" class="fav-rotor-nav fav-rotor-next" aria-label="Next favourite" data-fav-rotor-next>›</button>';
    }
    slidesHtml += '</div>';

    // Dot indicators
    var dotsHtml = '';
    if (count > 1) {
      dotsHtml += '<div class="fav-rotor-dots" role="tablist" aria-label="Slide navigation">';
      for (var d = 0; d < count; d++) {
        dotsHtml += '<button type="button" class="fav-rotor-dot' + (d === 0 ? ' active' : '') + '"'
          + ' role="tab" aria-selected="' + (d === 0 ? 'true' : 'false') + '"'
          + ' aria-label="Go to slide ' + (d + 1) + '"'
          + ' data-fav-rotor-dot="' + d + '"></button>';
      }
      dotsHtml += '</div>';
    }

    // Browse all CTA
    var ctaHtml = '<button type="button" class="fav-rotor-cta" id="fav-rotor-browse-cta">Browse all favourites  ↳</button>';

    html += window.BaseWidget.container(
      headerHtml +
      '<div class="widget-mini-preview fav-rotor-mini-preview" id="fav-rotor-mini-preview">' +
        '<span style="font-size:16px;" aria-hidden="true">⭐</span>' +
        '<span style="font-family:Outfit,sans-serif;font-weight:800;font-size:13px;color:var(--text-primary,#f8fafc);">' + count + ' favourite' + (count !== 1 ? 's' : '') + '</span>' +
      '</div>' +
      slidesHtml + dotsHtml + ctaHtml,
      'fav-rotor-widget'
    );
    return html;
  }

  function _goToSlide(slidesContainer, index, total) {
    if (!slidesContainer) return;
    var slides = slidesContainer.querySelectorAll('.fav-rotor-slide');
    var dots = slidesContainer.parentNode
      ? slidesContainer.parentNode.querySelectorAll('.fav-rotor-dot')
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
      ? slidesContainer.parentNode.querySelector('#fav-rotor-counter')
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

  function mountFavouritesRotorWidget(slotEl, props) {
    if (!slotEl) return;
    _mounted = true;
    slotEl.innerHTML = _buildHtml();

    var places = _readPlaces();
    var total = places.length;
    if (total <= 0) {
      // Still subscribe so the empty-state self-heals when the user
      // saves their first favourite from the map or trip planner.
      try {
        var store = window.appDataStore;
        if (store && typeof store.subscribe === 'function') {
      store.subscribe(function () {
        if (!_mounted) return;
        mountFavouritesRotorWidget(slotEl, props);
        _reattachWam(slotEl);
      });
        }
      } catch (_) { /* best-effort */ }
      return;
    }

    var slidesContainer = slotEl.querySelector('#fav-rotor-slides');
    if (!slidesContainer) return;

    // Reset to first slide
    _currentIndex = 0;
    _goToSlide(slidesContainer, 0, total);

    // ── Prev/Next buttons ──
    var prevBtn = slotEl.querySelector('[data-fav-rotor-prev]');
    var nextBtn = slotEl.querySelector('[data-fav-rotor-next]');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        _goToSlide(slidesContainer, _currentIndex - 1, total);
        // Reset auto-rotate timer on manual interaction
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
    slotEl.querySelectorAll('[data-fav-rotor-dot]').forEach(function (dot) {
      dot.addEventListener('click', function () {
        var idx = parseInt(dot.getAttribute('data-fav-rotor-dot'), 10);
        if (!isNaN(idx)) {
          _goToSlide(slidesContainer, idx, total);
          _startAutoRotate(slidesContainer, total);
        }
      });
    });

    // ── Browse all CTA button → open the Favourites panel ──
    var ctaBtn = slotEl.querySelector('#fav-rotor-browse-cta');
    if (ctaBtn) {
      ctaBtn.addEventListener('click', function () {
        _openFavouritesPanel();
      });
    }

    var emptyCta = slotEl.querySelector('#fav-rotor-empty-cta');
    if (emptyCta) {
      emptyCta.addEventListener('click', function () {
        _openFavouritesPanel();
      });
    }

    // ── Click on slide → open the Favourites panel ──
    slotEl.querySelectorAll('.fav-rotor-slide').forEach(function (slide) {
      slide.addEventListener('click', function () {
        try {
          if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
            window.globalRightInspector.mountPanel('favourites');
          } else if (typeof window.globalOpenFavouritesPanelInline === 'function') {
            window.globalOpenFavouritesPanelInline();
          }
        } catch (_) { /* best-effort */ }
      });
      // Make slides keyboard-navigable
      if (!slide.hasAttribute('tabindex')) slide.setAttribute('tabindex', '0');
    });

    // ── Helper to open the favourites panel ──
    function _openFavouritesPanel() {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
          window.globalRightInspector.mountPanel('favourites');
        } else if (typeof window.globalShowPanel === 'function') {
          window.globalShowPanel('favourites');
        }
      } catch (_) { /* best-effort */ }
    }

    // ── Start auto-rotation ──
    _startAutoRotate(slidesContainer, total);

    // ── Subscribe to data store changes ──
    // Guard: only subscribe once per mount; callback checks _mounted flag
    // so stale listeners from unmounted instances are harmless.
    try {
      var store = window.appDataStore;
      if (store && typeof store.subscribe === 'function') {
        store.subscribe(function () {
          if (!_mounted) return; // unmounted — skip re-render
          mountFavouritesRotorWidget(slotEl, props);
          _reattachWam(slotEl);
        });
      }
    } catch (_) { /* best-effort */ }
  }

  function unmountFavouritesRotorWidget(slotEl) {
    _mounted = false;
    _stopAutoRotate();
    _currentIndex = 0;
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountFavouritesRotorWidget = mountFavouritesRotorWidget;
    window.unmountFavouritesRotorWidget = unmountFavouritesRotorWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('FavouritesRotor', {
        mount: mountFavouritesRotorWidget,
        unmount: unmountFavouritesRotorWidget
      });
    }
  }
})();
