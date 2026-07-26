/**
 * SponsorWidget.mjs — dashboard "Sponsored Gear" carousel.
 * =====================================================================
 *
 * Shows ONE sponsored gear item at a time with a big hero picture card,
 * left/right arrow navigation, dot indicators, and auto-rotation every
 * 60 seconds. Mirrors the widget card chrome from sibling widgets.
 *
 * Mount contract (SRP, mirrors sibling widgets + DashboardView.mjs):
 *   window.mountSponsorWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountSponsorWidget(slotEl)    → clears slot + stops timer
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - NO `import` / `export` statements (GAS include-pipeline gotcha).
 *   - Window-attached; tests use vm.runInContext.
 */

(function () {
  'use strict';

  // ── Self-contained widget CSS ─────────────────────────────────────
  var SPONSOR_CSS = ''
    + '.sponsor-emoji{font-size:28px;flex-shrink:0}'
    + '.sponsor-body{flex:1;min-width:0}'
    + '.sponsor-title{font-family:Sora,sans-serif;font-weight:800;font-size:12px;margin-bottom:2px;color:var(--text-primary,#f8fafc)}'
    + '.sponsor-sub{font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.4;margin:0}'
    + '.sponsor-cta{display:inline-flex;align-items:center;gap:6px;background:rgba(241,196,15,0.1);border:1px solid rgba(241,196,15,0.30);color:#f1c40f;padding:7px 12px;border-radius:8px;font-size:10.5px;font-weight:800;letter-spacing:0.4px;text-transform:uppercase;text-decoration:none;cursor:pointer;transition:all 0.15s ease;font-family:inherit}'
    + '.sponsor-cta:hover{filter:brightness(1.1);transform:translateY(-1px)}';

  var SPONSORS = [
    {
      id: 'hyperlite-ultamid-2',
      name: 'UltaMid 2',
      brand: 'Hyperlite Mountain Gear',
      emoji: '⛺',
      desc: 'DCF mid shelter for 1–2 people with strong snow + wind load rating. Multi-season storm shelter.',
      why: 'Multi-season DCF shelter engineered for storm + snow load.',
      weight: '680g',
      category: 'Shelter',
      url: 'https://www.hyperlitemountaingear.com/products/ultamid-2',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1e293b 40%, #1a2332 100%)',
      accent: '#3b82f6'
    },
    {
      id: 'therm-a-rest-xlite',
      name: 'NeoAir XLite NXT',
      brand: 'Therm-a-Rest',
      emoji: '🛏️',
      desc: 'Lightweight inflatable sleeping pad with R-value 4.5 for 4-season comfort at only 354g.',
      why: 'Industry-standard inflatable pad — 4-season warmth at 354g.',
      weight: '354g',
      category: 'Sleep System',
      url: 'https://www.thermarest.com/shop/neoair-xlite-nxt',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1c2a1f 40%, #1a2321 100%)',
      accent: '#10b981'
    },
    {
      id: 'senchi-alpha-60-hoodie',
      name: 'Alpha Direct 60 Hoodie',
      brand: 'Senchi Designs',
      emoji: '🧥',
      desc: 'Polartec Alpha Direct midlayer that breathes while you move. Top-rated active insulation for cool-weather hikes.',
      why: 'Top-rated active insulation for cool-weather hikes under 20°C.',
      weight: '173g',
      category: 'Active Insulation',
      url: 'https://senchidesigns.com/products/alpha-direct-60-hoodie',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #251a2e 40%, #1d1a2e 100%)',
      accent: '#a78bfa'
    },
    {
      id: 'msr-pocketrocket-deluxe',
      name: 'PocketRocket Deluxe',
      brand: 'MSR',
      emoji: '🍳',
      desc: 'Canister stove with built-in pressure regulator for cold-weather use at just 83g.',
      why: 'Compact canister stove that performs in cold + low fuel conditions.',
      weight: '83g',
      category: 'Cookware',
      url: 'https://www.msrgear.com/p/pocketrocket-deluxe',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #2a1f1a 40%, #231f1a 100%)',
      accent: '#f59e0b'
    },
    {
      id: 'zpacks-plex-sol',
      name: 'Plex Solo Tent',
      brand: 'Zpacks',
      emoji: '🏕️',
      desc: 'Ultralight single-wall shelter pitched with a single trekking pole. Lightest 3-season shelter under 600g.',
      why: 'Lightest 3-season shelter under 600g for fast-and-light trips.',
      weight: '538g',
      category: 'Shelter',
      url: 'https://zpacks.com/products/plex-solo',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1a2a2e 40%, #15232a 100%)',
      accent: '#06b6d4'
    }
  ];

  // ── Active timers per slot (keyed by a data attr) ──
  var _timers = {};

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Builds the full carousel HTML for a given slot index. */
  function _buildHtml(slotIdx) {
    slotIdx = typeof slotIdx === 'number' ? slotIdx : 0;
    var s = SPONSORS[slotIdx] || SPONSORS[0];
    var total = SPONSORS.length;

    // Dot indicators
    var dots = '';
    for (var d = 0; d < total; d++) {
      var activeCls = (d === slotIdx) ? ' sp-carousel-dot--active' : '';
      dots += '<button type="button" class="sp-carousel-dot' + activeCls + '" data-sp-index="' + d + '" role="tab" aria-selected="' + (d === slotIdx ? 'true' : 'false') + '" aria-label="Slide ' + (d + 1) + ' of ' + total + '"><span></span></button>';
    }

    // Header row
    var h = window.BaseWidget.header('💎', 'Sponsored Gear', null, { titleId: 'sponsor-title' });

    // Body — single hero card
    var body =
      '<div class="sp-carousel" role="region" aria-roledescription="carousel" aria-label="Sponsored gear recommendations">' +

        // ── Hero picture card ──
        '<div class="sp-hero-card" style="background:' + _esc(s.gradient) + ';">' +
          '<div class="sp-hero-visual" aria-hidden="true">' +
            '<span class="sp-hero-emoji">' + s.emoji + '</span>' +
            '<span class="sp-sponsored-pill">SPONSORED</span>' +
          '</div>' +
          '<div class="sp-hero-info">' +
            '<div class="sp-hero-brand">' + _esc(s.brand) + '</div>' +
            '<div class="sp-hero-name">' + _esc(s.name) + '</div>' +
            '<div class="sp-hero-meta">' +
              '<span class="sp-hero-cat">' + _esc(s.category) + '</span>' +
              '<span class="sp-hero-weight">' + _esc(s.weight) + '</span>' +
            '</div>' +
            '<div class="sp-hero-why">' + _esc(s.why) + '</div>' +
          '</div>' +
          // ── Shop Now link (url intentionally NOT escaped — _esc would break & in query params) ──
          '<a class="sp-hero-cta" href="' + s.url + '" target="_blank" rel="noopener nofollow" role="button">' +
            'Shop Now ↗' +
          '</a>' +
        '</div>' +

        // ── Navigation bar: arrows + dots ──
        '<div class="sp-nav-bar">' +
          '<button type="button" class="sp-nav-arrow sp-nav-prev" aria-label="Previous slide" title="Previous">◂</button>' +
          '<div class="sp-carousel-dots" role="tablist" aria-label="Slide indicators">' +
            dots +
          '</div>' +
          '<button type="button" class="sp-nav-arrow sp-nav-next" aria-label="Next slide" title="Next">▸</button>' +
        '</div>' +

      '</div>';

    return '<style>' + SPONSOR_CSS + '</style>' + window.BaseWidget.container(h + body, 'sponsor-widget sp-carousel-widget', { labelledBy: 'sponsor-title' });
  }

  /** Apply sponsor data to the hero card DOM — pure content swap, no animation. */
  function _applySlideContent(heroCard, s) {
    heroCard.style.background = s.gradient;
    var visual = heroCard.querySelector('.sp-hero-visual');
    if (visual) {
      var emojiEl = visual.querySelector('.sp-hero-emoji');
      if (emojiEl) emojiEl.textContent = s.emoji;
    }
    var brandEl = heroCard.querySelector('.sp-hero-brand');
    if (brandEl) brandEl.textContent = s.brand;
    var nameEl = heroCard.querySelector('.sp-hero-name');
    if (nameEl) nameEl.textContent = s.name;
    var catEl = heroCard.querySelector('.sp-hero-cat');
    if (catEl) catEl.textContent = s.category;
    var wEl = heroCard.querySelector('.sp-hero-weight');
    if (wEl) wEl.textContent = s.weight;
    var whyEl = heroCard.querySelector('.sp-hero-why');
    if (whyEl) whyEl.textContent = s.why;
    var cta = heroCard.querySelector('.sp-hero-cta');
    if (cta) cta.href = s.url;
  }

  /** Slide to a specific index. Returns the new index. */
  function _slideTo(wrapperEl, newIdx) {
    var total = SPONSORS.length;
    if (total === 0) return 0;
    // Wrap around
    newIdx = ((newIdx % total) + total) % total;
    var s = SPONSORS[newIdx];
    if (!s) return 0;

    var heroCard = wrapperEl.querySelector('.sp-hero-card');
    if (!heroCard) return 0;

    // Update dots immediately (no animation needed)
    var dots = wrapperEl.querySelectorAll('.sp-carousel-dot');
    for (var i = 0; i < dots.length; i++) {
      dots[i].classList.toggle('sp-carousel-dot--active', i === newIdx);
      dots[i].setAttribute('aria-selected', i === newIdx ? 'true' : 'false');
    }

    // Store index
    wrapperEl.setAttribute('data-sp-index', String(newIdx));

    // Check reduced-motion preference — skip animation if set
    var prefersReduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      _applySlideContent(heroCard, s);
      return newIdx;
    }

    // ── Animated transition: fade-out → swap → fade-in ──
    heroCard.classList.add('sp-hero-transitioning');
    setTimeout(function () {
      _applySlideContent(heroCard, s);
      heroCard.classList.remove('sp-hero-transitioning');
    }, 180); // matches CSS exit duration

    return newIdx;
  }

  function _startTimer(wrapperEl, slotKey) {
    _stopTimer(slotKey);
    // Respect prefers-reduced-motion — skip auto-rotation
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    _timers[slotKey] = setInterval(function () {
      if (!wrapperEl || !wrapperEl.isConnected) {
        _stopTimer(slotKey);
        return;
      }
      var cur = parseInt(wrapperEl.getAttribute('data-sp-index') || '0', 10);
      _slideTo(wrapperEl, cur + 1);
    }, 60000); // 60 seconds
  }

  function _stopTimer(slotKey) {
    if (_timers[slotKey]) {
      clearInterval(_timers[slotKey]);
      delete _timers[slotKey];
    }
  }

  /** Wire arrow buttons, dot clicks, and keyboard nav. */
  function _wireNav(wrapperEl, slotKey) {
    if (!wrapperEl) return;

    // Previous arrow
    var prevBtn = wrapperEl.querySelector('.sp-nav-prev');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        var cur = parseInt(wrapperEl.getAttribute('data-sp-index') || '0', 10);
        _slideTo(wrapperEl, cur - 1);
        _startTimer(wrapperEl, slotKey); // reset timer on manual nav
      });
    }

    // Next arrow
    var nextBtn = wrapperEl.querySelector('.sp-nav-next');
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        var cur = parseInt(wrapperEl.getAttribute('data-sp-index') || '0', 10);
        _slideTo(wrapperEl, cur + 1);
        _startTimer(wrapperEl, slotKey);
      });
    }

    // Dot clicks
    var dots = wrapperEl.querySelectorAll('.sp-carousel-dot');
    for (var i = 0; i < dots.length; i++) {
      dots[i].addEventListener('click', function (e) {
        var idx = parseInt(this.getAttribute('data-sp-index') || '0', 10);
        _slideTo(wrapperEl, idx);
        _startTimer(wrapperEl, slotKey);
      });
    }

    // Keyboard nav on the carousel region
    wrapperEl.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        var cur = parseInt(wrapperEl.getAttribute('data-sp-index') || '0', 10);
        _slideTo(wrapperEl, cur - 1);
        _startTimer(wrapperEl, slotKey);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        var cur = parseInt(wrapperEl.getAttribute('data-sp-index') || '0', 10);
        _slideTo(wrapperEl, cur + 1);
        _startTimer(wrapperEl, slotKey);
      }
    });
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var s = window.localStorage && window.localStorage.getItem('td_locale');
      if (s === 'en' || s === 'es') return s;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var l = String(navigator.language).slice(0, 2).toLowerCase();
      if (l === 'en' || l === 'es') return l;
    }
    return 'en';
  }

  function mountSponsorWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    // Reuse stored key to avoid timer leaks on re-mount
    var slotKey = slotEl.getAttribute('data-sp-slot-key') || slotEl.id || ('sp-carousel-' + Math.random().toString(36).slice(2, 8));
    if (!slotEl.hasAttribute('data-sp-slot-key')) {
      slotEl.setAttribute('data-sp-slot-key', slotKey);
    }

    // Build initial HTML (slide 0)
    var html = _buildHtml(0);
    // Apply i18n
    if (typeof window !== 'undefined' && window.i18nDict) {
      var dict = window.i18nDict;
      html = html.replace(
        /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
        function (_m, tag, b, key, a, inner) {
          var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
          return '<' + tag + b + a + '>' + value + '</' + tag + '>';
        }
      );
    }
    slotEl.innerHTML = html;

    // Wire navigation + start timer
    var wrapper = slotEl.querySelector('.sp-carousel');
    if (wrapper) {
      _wireNav(wrapper, slotKey);
      _startTimer(wrapper, slotKey);
    }
  }

  function unmountSponsorWidget(slotEl) {
    if (!slotEl) return;
    var slotKey = slotEl.getAttribute('data-sp-slot-key');
    if (slotKey) _stopTimer(slotKey);
    slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.mountSponsorWidget = mountSponsorWidget;
    window.unmountSponsorWidget = unmountSponsorWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Sponsor', {
        mount: mountSponsorWidget,
        unmount: unmountSponsorWidget
      });
    }
  }
})();
