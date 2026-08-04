/**
 * SponsorWidget.mjs — dashboard "Sponsored Gear" carousel.
 * =====================================================================
 *
 * Shows ONE sponsored gear item at a time with a compact horizontal
 * hero card (emoji tile + brand/name/meta + one-line pitch + CTA),
 * left/right arrow navigation, dot indicators, and auto-rotation every
 * 60 seconds. Each sponsor tints the card with its own accent via CSS
 * custom properties (--sp-accent / --sp-grad), so the palette stays
 * token-driven and the legacy flat-yellow chrome is gone.
 *
 * Mount contract (SRP, mirrors sibling widgets + DashboardView.mjs):
 *   window.mountSponsorWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountSponsorWidget(slotEl)    → clears slot + stops timer
 *
 * Conventions (mirrors sibling widgets + AGENTS.md):
 *   - Real ESM module (PR-R4.5 Slice 1): explicit `export`s; window bridge assignments kept for legacy callers.
 *   - Window-attached; tests use vm.runInContext.
 */

  'use strict';

  // ── Self-contained widget CSS ─────────────────────────────────────
  var SPONSOR_CSS = ''
    + '.sp-carousel{position:relative}'
    // Compact horizontal hero card — no fixed min-height
    + '.sp-hero-card{--sp-accent:#06b6d4;--sp-pill-bg:rgba(6,182,212,0.14);--sp-tile:rgba(6,182,212,0.10);position:relative;width:100%;box-sizing:border-box;border-radius:var(--radius,12px);padding:12px 14px;display:flex;align-items:center;gap:12px;overflow:hidden;background:var(--sp-grad,linear-gradient(135deg,#0f172a 0%,#1e293b 100%));border:1px solid rgba(255,255,255,0.08);transition:border-color 0.2s ease,box-shadow 0.2s ease}'
    + '.sp-hero-card:hover{border-color:rgba(255,255,255,0.16);box-shadow:0 6px 20px rgba(0,0,0,0.35)}'
    + '.sp-hero-visual{flex-shrink:0;width:56px;height:56px;border-radius:12px;background:var(--sp-tile,rgba(255,255,255,0.06));border:1px solid rgba(255,255,255,0.12);display:flex;align-items:center;justify-content:center;font-size:26px;line-height:1;box-shadow:inset 0 0 0 1px rgba(255,255,255,0.04),0 4px 12px rgba(0,0,0,0.3);transition:transform 0.18s ease}'
    + '.sp-hero-card:hover .sp-hero-visual{transform:scale(1.04)}'
    + '.sp-hero-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;position:relative;z-index:1}'
    + '.sp-hero-brand-row{display:flex;align-items:center;gap:6px}'
    + '.sp-hero-brand{font-size:8px;font-weight:700;color:var(--text-tertiary,#64748b);text-transform:uppercase;letter-spacing:0.6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.sp-sponsored-pill{flex-shrink:0;font-size:7px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:var(--sp-accent,#06b6d4);background:var(--sp-pill-bg,rgba(6,182,212,0.14));border:1px solid color-mix(in srgb,var(--sp-accent,#06b6d4) 40%,transparent);padding:2px 8px;border-radius:999px}'
    + '.sp-hero-name{font-family:Outfit,sans-serif;font-weight:850;font-size:14px;color:var(--text-primary,#f8fafc);line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.sp-hero-meta{display:flex;align-items:center;gap:8px;font-size:9.5px;font-weight:700;color:var(--text-secondary,#94a3b8)}'
    + '.sp-hero-cat{color:var(--sp-accent,#06b6d4)}'
    + '.sp-hero-weight{font-family:Outfit,sans-serif;font-weight:800;color:var(--text-primary,#f8fafc)}'
    + '.sp-hero-why{font-size:9.5px;color:var(--text-secondary,#94a3b8);line-height:1.4;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}'
    + '.sp-hero-cta{display:inline-flex;align-items:center;gap:4px;padding:6px 13px;border-radius:8px;font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;text-decoration:none;cursor:pointer;color:var(--text-primary,#f8fafc);background:linear-gradient(135deg,var(--sp-accent,#06b6d4),color-mix(in srgb,var(--sp-accent,#06b6d4) 65%,#0891b2));box-shadow:0 2px 8px rgba(6,182,212,0.25);transition:all 0.15s ease;border:none;align-self:flex-start}'
    + '.sp-hero-cta:hover{filter:brightness(1.12);transform:translateY(-1px);box-shadow:0 6px 16px rgba(6,182,212,0.35)}'
    + '.sp-hero-cta:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.sp-nav-arrow{position:absolute;top:50%;transform:translateY(-50%);width:28px;height:28px;border-radius:50%;border:1px solid rgba(255,255,255,0.10);background:rgba(0,0,0,0.35);color:rgba(255,255,255,0.6);font-size:13px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.15s ease;z-index:2;backdrop-filter:blur(2px)}'
    + '.sp-nav-arrow:hover{background:rgba(0,0,0,0.6);color:#fff;border-color:rgba(255,255,255,0.25)}'
    + '.sp-nav-arrow:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.sp-nav-prev{left:5px}'
    + '.sp-nav-next{right:5px}'
    + '.sp-carousel-dots{position:absolute;bottom:7px;right:12px;display:flex;gap:5px;z-index:2}'
    + '.sp-carousel-dot{width:6px;height:6px;border-radius:50%;border:none;background:rgba(255,255,255,0.22);cursor:pointer;padding:0;transition:all 0.2s ease}'
    + '.sp-carousel-dot:hover{background:rgba(255,255,255,0.45)}'
    + '.sp-carousel-dot:focus-visible{outline:2px solid var(--accent,#06b6d4);outline-offset:2px}'
    + '.sp-carousel-dot--active{background:var(--sp-accent,#06b6d4);box-shadow:0 0 7px color-mix(in srgb,var(--sp-accent,#06b6d4) 60%,transparent);width:16px;border-radius:10px}'
    + '.sp-hero-transitioning .sp-hero-visual,.sp-hero-transitioning .sp-hero-info{opacity:0}'
    // Mini (collapsed) preview — class-based
    + '.sp-mini{display:flex;align-items:center;gap:10px}'
    + '.sp-mini-ico{width:36px;height:36px;border-radius:9px;background:var(--sp-tile,rgba(6,182,212,0.10));border:1px solid color-mix(in srgb,var(--sp-accent,#06b6d4) 30%,rgba(255,255,255,0.08));display:flex;align-items:center;justify-content:center;font-size:17px;flex-shrink:0}'
    + '.sp-mini-name{font-family:Outfit,sans-serif;font-weight:800;font-size:12px;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.sp-mini-brand{margin-left:auto;font-size:9px;color:var(--text-tertiary,#64748b);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:45%}'
    + '[data-widget-state="mini"] .sp-carousel{display:none!important}'
    // Polish -- photographic hero, 2-line pitch, UL badge, pause-on-hover.
    + '.sp-hero-img-wrap{position:absolute;inset:0;z-index:0;border-radius:inherit;overflow:hidden;background:var(--sp-grad,linear-gradient(135deg,#0f172a 0%,#1e293b 100%))}'
    + '.sp-hero-img{width:100%;height:100%;object-fit:cover;display:block;opacity:0.55;transition:opacity 0.4s ease,transform 0.6s ease}'
    + '.sp-hero-card[data-sp-img="missing"] .sp-hero-img{display:none}'
    + '.sp-hero-card:hover .sp-hero-img{opacity:0.78;transform:scale(1.04)}'
    + '.sp-hero-overlay{position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(120deg,rgba(7,10,19,0.82) 0%,rgba(7,10,19,0.55) 50%,rgba(7,10,19,0.32) 100%)}'
    + '.sp-hero-visual,.sp-hero-info,.sp-carousel-dots{position:relative;z-index:2}'
    + '.sp-hero-card[data-sp-img="present"] .sp-hero-visual{width:44px;height:44px;font-size:20px;border-radius:10px}'
    + '.sp-hero-card[data-sp-img="present"] .sp-hero-info{padding-left:4px}'
    + '.sp-hero-why{-webkit-line-clamp:2;line-clamp:2}'
    + '.sp-weight-ul{display:inline-flex;align-items:center;gap:2px;font-size:7.5px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:#051018;background:linear-gradient(135deg,#67e8f9,#22d3ee);border:1px solid rgba(103,232,249,0.6);padding:1px 6px;border-radius:99px;margin-right:4px;box-shadow:0 1px 3px rgba(0,0,0,0.4)}'
    + '.sp-weight-ul::before{content:"⚡"}'
    + '.sp-carousel-pause-hint{position:absolute;bottom:7px;left:8px;z-index:3;font-size:7.5px;color:var(--text-secondary,#94a3b8);opacity:0;transition:opacity 0.2s ease;pointer-events:none;background:rgba(7,10,19,0.5);padding:1px 6px;border-radius:99px}'
    + '.sp-hero-card.sp-hero-paused .sp-carousel-pause-hint{opacity:0.95}'
    + '@media (prefers-reduced-motion:reduce){'
    + '.sp-hero-visual,.sp-hero-info,.sp-carousel-dot,.sp-nav-arrow,.sp-hero-cta,.sp-hero-img{transition:none!important}'
    + '.sp-hero-cta:hover{transform:none}'
    + '.sp-hero-card:hover .sp-hero-visual,.sp-hero-card:hover .sp-hero-img{transform:none}'
    + '}';

  var SPONSORS = [
    {
      id: 'hyperlite-ultamid-2',
      name: 'UltaMid 2',
      brand: 'Hyperlite Mountain Gear',
      emoji: '⛺',
      why: 'Multi-season DCF shelter engineered for storm + snow load.',
      weight: '680g',
      category: 'Shelter',
      url: 'https://www.hyperlitemountaingear.com/products/ultamid-2',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1e293b 40%, #1a2332 100%)',
      accent: '#3b82f6',
      image: 'https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=800&q=80',
      alt: 'Ultralight DCF tent pitched on a mountain ridge'
    },
    {
      id: 'therm-a-rest-xlite',
      name: 'NeoAir XLite NXT',
      brand: 'Therm-a-Rest',
      emoji: '🛏️',
      why: 'Industry-standard inflatable pad — 4-season warmth at 354g.',
      weight: '354g',
      category: 'Sleep System',
      url: 'https://www.thermarest.com/shop/neoair-xlite-nxt',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1c2a1f 40%, #1a2321 100%)',
      accent: '#10b981',
      image: 'https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=800&q=80',
      alt: 'Hiker resting on a ridge -- ultralight sleep system in action'
    },
    {
      id: 'senchi-alpha-60-hoodie',
      name: 'Alpha Direct 60 Hoodie',
      brand: 'Senchi Designs',
      emoji: '🧥',
      why: 'Top-rated active insulation for cool-weather hikes under 20°C.',
      weight: '173g',
      category: 'Active Insulation',
      url: 'https://senchidesigns.com/products/alpha-direct-60-hoodie',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #251a2e 40%, #1d1a2e 100%)',
      accent: '#a78bfa',
      image: 'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=800&q=80',
      alt: 'Cold-weather hiking on a snowy ridge'
    },
    {
      id: 'msr-pocketrocket-deluxe',
      name: 'PocketRocket Deluxe',
      brand: 'MSR',
      emoji: '🍳',
      why: 'Compact canister stove that performs in cold + low fuel conditions.',
      weight: '83g',
      category: 'Cookware',
      url: 'https://www.msrgear.com/p/pocketrocket-deluxe',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #2a1f1a 40%, #231f1a 100%)',
      accent: '#f59e0b',
      image: 'https://images.unsplash.com/photo-1500964757637-c85e8a162699?auto=format&fit=crop&w=800&q=80',
      alt: 'Backcountry canyon scenery -- stove-friendly trip'
    },
    {
      id: 'zpacks-plex-sol',
      name: 'Plex Solo Tent',
      brand: 'Zpacks',
      emoji: '🏕️',
      why: 'Lightest 3-season shelter under 600g for fast-and-light trips.',
      weight: '538g',
      category: 'Shelter',
      url: 'https://zpacks.com/products/plex-solo',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1a2a2e 40%, #15232a 100%)',
      accent: '#06b6d4',
      image: 'https://images.unsplash.com/photo-1465447142348-e9952c393450?auto=format&fit=crop&w=800&q=80',
      alt: 'Ultralight single-wall shelter under forest canopy'
    }
  ];

  // ── Active timers per slot (keyed by a data attr) ──
  var _timers = {};

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Inline CSS custom properties for a sponsor (accent + gradient). */
  function _spVars(s) {
    var a = s.accent || '#06b6d4';
    return '--sp-accent:' + a + ';--sp-grad:' + (s.gradient || '') + ';'
      + '--sp-pill-bg:rgba(' + _hexRgb(a) + ',0.14);--sp-tile:rgba(' + _hexRgb(a) + ',0.10);';
  }

  /** '#3b82f6' → '59,130,246' (for rgba tinting). Handles 3/6-digit hex. */
  function _hexRgb(hex) {
    if (!hex || typeof hex !== 'string') return '6,182,212';
    var h = hex.replace('#', '').trim();
    if (h.length === 3) {
      h = h.split('').map(function (c) { return c + c; }).join('');
    }
    var n = parseInt(h, 16);
    if (isNaN(n) || h.length !== 6) return '6,182,212';
    return ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  }

  /** Parse a suffixed weight string ('680g', '0.4 kg') into grams. */
  function _getWeightGrams(weight) {
    var s = String(weight == null ? '' : weight);
    var m = s.match(/(\d+(?:\.\d+)?)/);
    if (!m) return 0;
    var n = parseFloat(m[1]);
    if (/kg/i.test(s)) return n * 1000;
    return n;
  }
  /** True when the gear qualifies as ultralight (< 500g). */
  function _isUl(weight) {
    var grams = _getWeightGrams(weight);
    return grams > 0 && grams < 500;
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
    var h = window.BaseWidget.header('💎', 'Sponsored Gear', null, { titleId: 'sponsor-title', i18nKey: 'widget.title.sponsoredGear' });

    // Mini-preview: current product name (class-based, token-tinted)
    var miniPreview = '<div class="widget-mini-preview sp-mini" style="' + _spVars(s) + '">' +
      '<div class="sp-mini-ico" aria-hidden="true">💎</div>' +
      '<div class="sp-mini-name">' + _esc(s.name) + '</div>' +
      '<div class="sp-mini-brand">' + _esc(s.brand) + '</div>' +
    '</div>';

    // Body — compact horizontal hero card with arrows + dots
    var body =
      '<div class="sp-carousel" role="region" aria-roledescription="carousel" aria-label="Sponsored gear recommendations">' +

        '<div class="sp-hero-card" data-sp-img="' + (s.image ? 'present' : 'missing') + '" style="' + _spVars(s) + '">' +
          (s.image ? '<div class="sp-hero-img-wrap"><img class="sp-hero-img" src="' + s.image + '" alt="' + _esc(s.alt || s.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>' : '') +
          '<div class="sp-hero-overlay" aria-hidden="true"></div>' +
          // ── Overlay arrows ──
          '<button type="button" class="sp-nav-arrow sp-nav-prev" aria-label="Previous slide">◂</button>' +
          '<button type="button" class="sp-nav-arrow sp-nav-next" aria-label="Next slide">▸</button>' +

          // ── Emoji tile ──
          '<div class="sp-hero-visual" aria-hidden="true">' + s.emoji + '</div>' +

          // ── Info column ──
          '<div class="sp-hero-info">' +
            '<div class="sp-hero-brand-row">' +
              '<span class="sp-hero-brand">' + _esc(s.brand) + '</span>' +
              '<span class="sp-sponsored-pill" data-i18n="sponsorSlideshow.pill">SPONSORED</span>' +
            '</div>' +
            '<div class="sp-hero-name">' + _esc(s.name) + '</div>' +
            '<div class="sp-hero-meta">' +
              '<span class="sp-hero-cat">' + _esc(s.category) + '</span>' +
              '<span aria-hidden="true">·</span>' +
              '<span class="sp-hero-weight">' + (_isUl(s.weight) ? '<span class="sp-weight-ul">UL</span>' : '') + _esc(s.weight) + '</span>' +
            '</div>' +
            '<div class="sp-hero-why">' + _esc(s.why) + '</div>' +
            '<a class="sp-hero-cta" href="' + s.url + '" target="_blank" rel="noopener nofollow" role="button"><span data-i18n="sponsorSlideshow.cta">Shop Now</span> ↗</a>' +
          '</div>' +

          // ── Dots (inline at card bottom-right) ──
          '<div class="sp-carousel-pause-hint" aria-hidden="true">⏸ paused</div>' +
        '<div class="sp-carousel-dots" role="tablist" aria-label="Slide indicators">' +
            dots +
          '</div>' +
        '</div>' +

      '</div>';

    return '<style>' + SPONSOR_CSS + '</style>' + window.BaseWidget.container(h + miniPreview + body, 'sponsor-widget sp-carousel-widget', { labelledBy: 'sponsor-title' });
  }

  /** Apply sponsor data to the hero card DOM — pure content swap, no animation. */
  function _applySlideContent(heroCard, s) {
    heroCard.style.setProperty('--sp-accent', s.accent || '#06b6d4');
    heroCard.style.setProperty('--sp-grad', s.gradient || '');
    heroCard.style.setProperty('--sp-pill-bg', 'rgba(' + _hexRgb(s.accent) + ',0.14)');
    heroCard.style.setProperty('--sp-tile', 'rgba(' + _hexRgb(s.accent) + ',0.10)');
    // Swap the staged photo overlay (s.image changes per slide)
    var img = heroCard.querySelector('.sp-hero-img');
    if (img) {
      if (s.image) {
        img.src = s.image;
        img.alt = s.alt || s.name || '';
        heroCard.setAttribute('data-sp-img', 'present');
      } else {
        heroCard.setAttribute('data-sp-img', 'missing');
      }
    }
    var visual = heroCard.querySelector('.sp-hero-visual');
    if (visual) visual.textContent = s.emoji;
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

  /**
   * Pause auto-rotation while the user is reading / hovering / has keyboard
   * focus on the hero card. Resume on mouseleave/blur. Honors
   * prefers-reduced-motion via _startTimer's existing guard.
   */
  function _wirePauseHover(wrapperEl, slotKey) {
    var heroCard = wrapperEl.querySelector('.sp-hero-card');
    if (!heroCard) return;
    function pause() {
      _stopTimer(slotKey);
      heroCard.classList.add('sp-hero-paused');
    }
    function resume() {
      heroCard.classList.remove('sp-hero-paused');
      _startTimer(wrapperEl, slotKey);
    }
    heroCard.addEventListener('mouseenter', pause);
    heroCard.addEventListener('mouseleave', resume);
    heroCard.addEventListener('focusin', pause);
    heroCard.addEventListener('focusout', resume);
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
      _wirePauseHover(wrapper, slotKey);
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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountSponsorWidget, unmountSponsorWidget };
