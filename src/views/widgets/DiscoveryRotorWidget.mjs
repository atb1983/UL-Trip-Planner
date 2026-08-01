/**
 * DiscoveryRotorWidget.mjs — dashboard rotating discovery showcase.
 * ====================================================================
 *
 * Renders a visual, image-backed hero card that cycles through the user's
 * saved locations sorted by proximity (closest first). Each slide shows
 * the location's background image (or emoji fallback), name, region,
 * distance badge, and tag chips. Auto-advances every 60s; manual
 * prev/next arrows + dot indicators let the user browse at their own pace.
 *
 * Visual theme: 🧭 amber/gold palette — distinct from the ⭐ cyan
 * FavouritesRotorWidget.
 *
 * Mount contract: window.mountDiscoveryRotorWidget / window.unmountDiscoveryRotorWidget
 * Conventions: NO import/export, window-attached, GAS-safe (var, no arrows).
 */

(function () {
  'use strict';

  var ROTATE_INTERVAL_MS = 60000;
  var _activeTimer = null;
  var _currentIndex = 0;
  var _mounted = false;

  function _readPlaces() {
    var places = [];
    if (typeof window === 'undefined') return places;
    try {
      var store = window.appDataStore;
      if (store && typeof store.getFavourites === 'function') {
        var arr = store.getFavourites();
        if (Array.isArray(arr)) return arr;
      }
    } catch (_) {}
    try {
      if (window.localStorage) {
        var raw = window.localStorage.getItem('td_favourite_places');
        if (raw) { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) return parsed; }
      }
    } catch (_) {}
    return places;
  }

  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _escAttr(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;'); }

  function _homeLocation() {
    if (typeof window === 'undefined' || !window.globalLocationStore) return null;
    try { return window.globalLocationStore.getHomeLocationFlat(); } catch (_) { return null; }
  }

  function _haversineKm(lat1, lon1, lat2, lon2) {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a = Math.sin(dLat/2)*Math.sin(dLat/2) + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)*Math.sin(dLon/2);
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  function _thumbForPlace(p) {
    if (!p || typeof p !== 'object') return '📍';
    if (p.icon) return String(p.icon).slice(0, 2);
    if (Array.isArray(p.tags) && p.tags.length) {
      var t = ' ' + String(p.tags[0]).toLowerCase() + ' ';
      if (t.indexOf(' mountain ') >= 0 || t.indexOf(' peak ') >= 0) return '🏔️';
      if (t.indexOf(' lake ') >= 0 || t.indexOf(' water ') >= 0) return '🏞️';
      if (t.indexOf(' forest ') >= 0 || t.indexOf(' trail ') >= 0) return '🌲';
      if (t.indexOf(' beach ') >= 0 || t.indexOf(' coast ') >= 0) return '🏖️';
      if (t.indexOf(' desert ') >= 0) return '🏜️';
      if (t.indexOf(' park ') >= 0 || t.indexOf(' camping ') >= 0) return '🏕️';
      if (t.indexOf(' city ') >= 0 || t.indexOf(' urban ') >= 0) return '🏙️';
      return '🏷️';
    }
    return '📍';
  }

  function _sortByDistance(places) {
    var home = _homeLocation();
    var withDist = places.map(function (p, i) {
      var d = null;
      if (home && p && typeof p.lat === 'number' && typeof p.lon === 'number')
        d = _haversineKm(home.lat, home.lon, p.lat, p.lon);
      return { place: p, index: i, dist: d };
    });
    var have = withDist.some(function (x) { return x.dist != null; });
    if (have) withDist.sort(function (a, b) { if (a.dist == null) return 1; if (b.dist == null) return -1; return a.dist - b.dist; });
    return withDist;
  }

  function _buildSlideHtml(entry, index, isActive) {
    var p = entry.place, dist = entry.dist;
    var name = (p && (p.name || p.locationName || p.city)) || 'Location';
    var region = (p && p.region) || '', country = (p && p.country) || '';
    var loc = [region, country].filter(Boolean).join(', ');
    var img = (p && p.image) ? String(p.image) : '';
    var wiki = (p && p.wiki) ? String(p.wiki) : '';
    var excerpt = (p && p.excerpt) ? String(p.excerpt) : '';
    var tags = (p && Array.isArray(p.tags)) ? p.tags.slice(0,3).filter(function(t){return t!=null&&String(t).trim();}) : [];
    var thumb = _esc(_thumbForPlace(p));

    var bgStyle = img
      ? 'background-image:linear-gradient(180deg,rgba(0,0,0,0.1) 0%,rgba(0,0,0,0.55) 50%,rgba(0,0,0,0.85) 100%),url(' + _escAttr(img) + ');background-size:cover;background-position:center'
      : 'background:linear-gradient(135deg,rgba(245,158,11,0.18) 0%,rgba(251,191,36,0.12) 50%,rgba(0,0,0,0.5) 100%)';

    var html = '<div class="disc-rotor-slide' + (isActive?' active':'') + '"'
      + ' data-disc-rotor-index="' + index + '" style="' + bgStyle + '"'
      + ' role="group" aria-roledescription="slide" aria-label="' + _escAttr(name) + '"'
      + (isActive ? '' : ' hidden') + '>';
    if (!img) html += '<div class="disc-rotor-emoji" aria-hidden="true">' + thumb + '</div>';
    html += '<div class="disc-rotor-content">'
      + '<div class="disc-rotor-name">' + _esc(name) + '</div>';

    if (loc) html += '<div class="disc-rotor-loc">📍 ' + _esc(loc) + '</div>';
    html += '<div class="disc-rotor-meta">';
    if (dist != null) html += '<span class="disc-rotor-dist">' + dist + ' km away</span>';
    if (wiki) html += '<a href="' + _escAttr(wiki) + '" target="_blank" rel="noopener" class="disc-rotor-wiki" onclick="event.stopPropagation()">🌐 Wikipedia</a>';
    html += '</div>';

    if (tags.length) {
      html += '<div class="disc-rotor-tags">';
      for (var j = 0; j < tags.length; j++) html += '<span class="disc-rotor-chip">' + _esc(String(tags[j])) + '</span>';
      html += '</div>';
    }
    if (excerpt) html += '<div class="disc-rotor-excerpt">' + _esc(excerpt.slice(0,160)) + (excerpt.length>160?'…':'') + '</div>';
    html += '</div></div>';
    return html;
  }

  function _widgetCss() {
    return ''
    + '.disc-rotor-widget{overflow:hidden}'
    + '.disc-rotor-slides{position:relative;width:100%;height:150px;overflow:hidden;border-radius:var(--radius,12px);margin-bottom:6px}'
    + '.disc-rotor-slide{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;padding:14px 14px 12px;cursor:pointer;transition:opacity 0.4s ease;outline-offset:-2px}'
    + '.disc-rotor-slide:focus-visible{outline:2px solid var(--warning,#f59e0b);outline-offset:2px}'
    + '.disc-rotor-slide:not(.active){opacity:0;pointer-events:none;transition:opacity 0s}'
    + '.disc-rotor-slide.active{opacity:1;pointer-events:auto}'
    + '.disc-rotor-emoji{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:40px;opacity:0.25;pointer-events:none}'
    + '.disc-rotor-content{position:relative;z-index:1}'
    + '.disc-rotor-name{font-family:Outfit,sans-serif;font-weight:800;font-size:15px;color:#fff;text-shadow:0 2px 6px rgba(0,0,0,0.6);line-height:1.2;margin-bottom:3px}'
    + '.disc-rotor-loc{font-size:10px;font-weight:600;color:rgba(255,255,255,0.8);text-shadow:0 1px 4px rgba(0,0,0,0.5);margin-bottom:6px}'
    + '.disc-rotor-meta{display:flex;align-items:center;gap:12px;margin-bottom:8px;flex-wrap:wrap}'
    + '.disc-rotor-dist{font-size:10px;font-weight:700;color:rgba(255,255,255,0.85);background:rgba(245,158,11,0.22);padding:3px 10px;border-radius:20px;border:1px solid rgba(245,158,11,0.3)}'
    + '.disc-rotor-wiki{font-size:10px;font-weight:700;color:var(--warning,#f59e0b);text-decoration:none;padding:3px 10px;background:rgba(245,158,11,0.12);border-radius:20px;border:1px solid rgba(245,158,11,0.22);transition:background 0.15s}'
    + '.disc-rotor-wiki:hover{background:rgba(245,158,11,0.24)}'
    + '.disc-rotor-tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}'
    + '.disc-rotor-chip{font-size:9px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;color:var(--text-secondary,#94a3b8);background:rgba(255,255,255,0.08);padding:3px 9px;border-radius:6px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08))}'
    + '.disc-rotor-excerpt{font-size:10px;line-height:1.4;color:rgba(255,255,255,0.65);text-shadow:0 1px 3px rgba(0,0,0,0.4)}'
    + '.disc-rotor-empty{text-align:center;padding:40px 20px 32px}'
    + '.disc-rotor-empty-ico{font-size:40px;margin-bottom:10px;opacity:0.5}'
    + '.disc-rotor-empty-title{font-family:Outfit,sans-serif;font-weight:800;font-size:16px;color:var(--text-primary,#f8fafc);margin-bottom:6px}'
    + '.disc-rotor-empty-sub{font-size:11px;color:var(--text-tertiary,#64748b);line-height:1.5;max-width:320px;margin:0 auto}'
    // Nav arrows — overlay the slide area, vertically centered left/right.
    + '.disc-rotor-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:3;width:28px;height:28px;border-radius:50%;border:1px solid var(--border-strong,rgba(255,255,255,0.12));background:var(--glass,rgba(15,23,42,0.55));color:var(--text-secondary,#94a3b8);font-size:16px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:all 0.15s ease;backdrop-filter:blur(4px)}'
    + '.disc-rotor-nav:hover{background:var(--glass-strong,rgba(7,10,19,0.75));color:#fbbf24;border-color:rgba(245,158,11,0.35)}'
    + '.disc-rotor-prev{left:6px}'
    + '.disc-rotor-next{right:6px}'
    + '.disc-rotor-cta{display:block;width:100%;text-align:center;padding:8px 0;margin-top:4px;font-size:10.5px;font-weight:700;color:var(--warning,#f59e0b);background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.2);border-radius:8px;cursor:pointer;font-family:inherit;transition:all 0.15s ease}'
    + '.disc-rotor-cta:hover{background:rgba(245,158,11,0.20);border-color:rgba(245,158,11,0.35)}'
    + '.disc-rotor-cta-empty{margin-top:14px}'
    + '.disc-rotor-dots{display:flex;justify-content:center;gap:8px;padding:2px 0 6px}'
    + '.disc-rotor-dot{width:8px;height:8px;border-radius:50%;border:none;background:rgba(255,255,255,0.15);cursor:pointer;padding:0;transition:all 0.2s ease}'
    + '.disc-rotor-dot:hover{background:rgba(255,255,255,0.3)}'
    + '.disc-rotor-dot.active{background:var(--warning,#f59e0b);box-shadow:0 0 6px rgba(245,158,11,0.5);width:20px;border-radius:10px}'
    + '.disc-mini-count{font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc)}'
    + '.disc-mini-nearest{font-size:10px;font-weight:700;color:var(--warning,#f59e0b);margin-left:auto;white-space:nowrap}'
    + '@media (prefers-reduced-motion:reduce){.disc-rotor-slide,.disc-rotor-nav{transition:none}}';
  }

  function _buildHtml() {
    var sorted = _sortByDistance(_readPlaces());
    var count = sorted.length, css = _widgetCss();

    if (count === 0) {
      return '<style>' + css + '</style>'
        + window.BaseWidget.container(
            window.BaseWidget.header('🧭', 'DISCOVER', null, { i18nKey: 'widget.title.discover' }) +
            '<div class="widget-mini-preview"><span style="font-size:14px;" aria-hidden="true">🧭</span><span class="disc-mini-count">No destinations yet</span></div>' +
            '<div class="disc-rotor-empty"><div class="disc-rotor-empty-ico">🧭</div>'
            + '<div class="disc-rotor-empty-title">No destinations yet</div>'
            + '<p class="disc-rotor-empty-sub">Save locations to explore nearby spots.</p>'
            + '<button type="button" class="disc-rotor-cta disc-rotor-cta-empty" id="disc-rotor-empty-cta">Open Discovery Panel</button>'
            + '</div>',
            'disc-rotor-widget',
            { labelledBy: undefined }
          );
    }

    var closestDist = null;
    for (var i = 0; i < sorted.length; i++) { if (sorted[i].dist != null) { closestDist = sorted[i].dist; break; } }

    var metaExtra = '<span class="w-meta" id="disc-rotor-counter">1 / ' + count + '</span>';
    if (closestDist != null) metaExtra += '<span class="w-meta" style="margin-left:6px;color:var(--warning,#f59e0b)">· ' + closestDist + ' km nearest</span>';
    metaExtra += '<div class="widget-actions">'
      + '<button type="button" class="disc-rotor-open-btn" id="disc-rotor-open-btn" aria-label="Open discovery panel" style="width:28px;height:28px;border-radius:6px;border:1px solid var(--border-mockup,rgba(255,255,255,0.08));background:rgba(255,255,255,0.04);color:var(--text-secondary,#94a3b8);cursor:pointer;font-size:12px;display:inline-flex;align-items:center;justify-content:center;transition:all 0.15s;">↗</button></div>';

    var headerHtml = window.BaseWidget.header('🧭', 'DISCOVER', null, { metaHtml: metaExtra, i18nKey: 'widget.title.discover' });

    // Build slides + dots BEFORE html (html references them below — a prior
    // var-hoisting bug left them undefined here, silently breaking the rotor).
    var slidesHtml = '<div class="disc-rotor-slides" id="disc-rotor-slides">';
    // Arrows only make sense with 2+ slides — same gate as the dots below.
    if (count > 1) slidesHtml += '<button type="button" class="disc-rotor-nav disc-rotor-prev" aria-label="Previous destination" data-disc-rotor-prev>‹</button>';
    for (var k = 0; k < count; k++) slidesHtml += _buildSlideHtml(sorted[k], k, k === 0);
    if (count > 1) slidesHtml += '<button type="button" class="disc-rotor-nav disc-rotor-next" aria-label="Next destination" data-disc-rotor-next>›</button>';
    slidesHtml += '</div>';

    var dotsHtml = '';
    if (count > 1) {
      dotsHtml += '<div class="disc-rotor-dots" role="tablist" aria-label="Slide navigation">';
      for (var d = 0; d < count; d++)
        dotsHtml += '<button type="button" class="disc-rotor-dot' + (d===0?' active':'') + '"'
          + ' role="tab" aria-selected="' + (d===0?'true':'false') + '"'
          + ' aria-label="Go to slide ' + (d+1) + '" data-disc-rotor-dot="' + d + '"></button>';
      dotsHtml += '</div>';
    }

    var html = '<style>' + css + '</style>'
      + window.BaseWidget.container(
          headerHtml +
          '<div class="widget-mini-preview">' +
            '<span style="font-size:14px;" aria-hidden="true">🧭</span>' +
            '<span class="disc-mini-count">' + count + (count === 1 ? ' destination' : ' destinations') + '</span>' +
            (closestDist != null ? '<span class="disc-mini-nearest">' + closestDist + ' km nearest</span>' : '') +
          '</div>' +
          slidesHtml + dotsHtml,
          'disc-rotor-widget'
        );

    return html;
  }

  function _goToSlide(slidesContainer, index, total) {
    if (!slidesContainer) return;
    var slides = slidesContainer.querySelectorAll('.disc-rotor-slide');
    var dots = slidesContainer.parentNode ? slidesContainer.parentNode.querySelectorAll('.disc-rotor-dot') : [];
    if (!slides.length) return;
    var idx = index;
    if (idx < 0) idx = total - 1;
    if (idx >= total) idx = 0;
    for (var s = 0; s < slides.length; s++) { slides[s].hidden = (s !== idx); slides[s].classList.toggle('active', s === idx); }
    for (var d = 0; d < dots.length; d++) { dots[d].classList.toggle('active', d === idx); dots[d].setAttribute('aria-selected', d===idx?'true':'false'); }
    var counter = slidesContainer.parentNode ? slidesContainer.parentNode.querySelector('#disc-rotor-counter') : null;
    if (counter) counter.textContent = (idx + 1) + ' / ' + total;
    _currentIndex = idx;
  }

  function _startAutoRotate(slidesContainer, total) {
    _stopAutoRotate();
    if (total <= 1) return;
    _activeTimer = setInterval(function () { _goToSlide(slidesContainer, _currentIndex + 1, total); }, ROTATE_INTERVAL_MS);
  }
  function _stopAutoRotate() { if (_activeTimer) { clearInterval(_activeTimer); _activeTimer = null; } }

  function mountDiscoveryRotorWidget(slotEl, props) {
    if (!slotEl) return;
    _mounted = true;
    slotEl.innerHTML = _buildHtml();
    var places = _readPlaces(), total = places.length;
    if (total <= 0) {
      var emptyCta = slotEl.querySelector('#disc-rotor-empty-cta');
      if (emptyCta) {
        emptyCta.addEventListener('click', function () {
          try {
            if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') {
              window.globalRightInspector.mountPanel('discovery');
            }
          } catch (_) {}
        });
      }
      _weakSubscribe(slotEl, props);
      return;
    }
    var slidesContainer = slotEl.querySelector('#disc-rotor-slides');
    if (!slidesContainer) return;
    _currentIndex = 0;
    _goToSlide(slidesContainer, 0, total);

    var prevBtn = slotEl.querySelector('[data-disc-rotor-prev]');
    var nextBtn = slotEl.querySelector('[data-disc-rotor-next]');
    var openBtn = slotEl.querySelector('#disc-rotor-open-btn');
    if (prevBtn) prevBtn.addEventListener('click', function () { _goToSlide(slidesContainer, _currentIndex - 1, total); _startAutoRotate(slidesContainer, total); });
    if (nextBtn) nextBtn.addEventListener('click', function () { _goToSlide(slidesContainer, _currentIndex + 1, total); _startAutoRotate(slidesContainer, total); });
    if (openBtn) openBtn.addEventListener('click', function (e) { e.stopPropagation(); try { if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') window.globalRightInspector.mountPanel('discovery'); } catch (_) {} });

    slotEl.querySelectorAll('[data-disc-rotor-dot]').forEach(function (dot) {
      dot.addEventListener('click', function () { var idx = parseInt(dot.getAttribute('data-disc-rotor-dot'), 10); if (!isNaN(idx)) { _goToSlide(slidesContainer, idx, total); _startAutoRotate(slidesContainer, total); } });
    });

    slotEl.querySelectorAll('.disc-rotor-slide').forEach(function (slide) {
      slide.addEventListener('click', function () {
        try { if (window.globalRightInspector && typeof window.globalRightInspector.mountPanel === 'function') window.globalRightInspector.mountPanel('discovery'); } catch (_) {}
      });
      if (!slide.hasAttribute('tabindex')) slide.setAttribute('tabindex', '0');
    });

    _startAutoRotate(slidesContainer, total);
    _weakSubscribe(slotEl, props);
  }

  function _weakSubscribe(slotEl, props) {
    try {
      var store = window.appDataStore;
      if (store && typeof store.subscribe === 'function') store.subscribe(function () { if (!_mounted) return; mountDiscoveryRotorWidget(slotEl, props); });
    } catch (_) {}
  }

  function unmountDiscoveryRotorWidget(slotEl) { _mounted = false; _stopAutoRotate(); _currentIndex = 0; if (slotEl) slotEl.innerHTML = ''; }

  if (typeof window !== 'undefined') {
    window.mountDiscoveryRotorWidget = mountDiscoveryRotorWidget;
    window.unmountDiscoveryRotorWidget = unmountDiscoveryRotorWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('DiscoveryRotor', {
        mount: mountDiscoveryRotorWidget,
        unmount: unmountDiscoveryRotorWidget
      });
    }
  }
})();
