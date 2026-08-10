/**
 * SponsorWidget.mjs — dashboard "Sponsored Gear" carousel.
 * =====================================================================
 *
 * Shows ONE sponsored gear item at a time with an image-first editorial
 * card (large product/trail image + brand/name/meta + pitch + CTA),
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
    + '.sp-hero-card{--sp-accent:#06b6d4;--sp-pill-bg:rgba(6,182,212,0.14);--sp-tile:rgba(6,182,212,0.10);position:relative;width:100%;box-sizing:border-box;border-radius:var(--radius-xl,18px);display:block;min-height:302px;padding:0;overflow:hidden;background:var(--sp-grad,linear-gradient(135deg,#0f172a,#1e293b));border:1px solid rgba(255,255,255,0.14);border-top:1px solid var(--sp-accent,#06b6d4);box-shadow:0 16px 44px rgba(0,0,0,0.5),inset 0 1px 0 rgba(255,255,255,0.12);transition:all 0.3s cubic-bezier(0.4,0,0.2,1)}'
    + '.sp-hero-card:hover{transform:translateY(-3px);border-color:var(--sp-accent,#06b6d4);box-shadow:0 22px 52px rgba(0,0,0,0.6),0 0 28px color-mix(in srgb,var(--sp-accent,#06b6d4) 35%,transparent)}'
    + '.sp-hero-img-wrap{position:absolute;inset:0;height:auto;border-radius:inherit;background:var(--sp-grad,linear-gradient(135deg,#0f172a,#1e293b));overflow:hidden}'
    + '.sp-hero-img{width:100%;height:100%;object-fit:cover;opacity:0.96;transform:scale(1.01);transition:opacity 0.4s ease,transform 0.7s cubic-bezier(0.4,0,0.2,1)}'
    + '.sp-hero-card[data-sp-img="missing"] .sp-hero-img{display:none}'
    + '.sp-hero-card:hover .sp-hero-img{opacity:1;transform:scale(1.055)}'
    + '.sp-hero-overlay{position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(180deg,rgba(7,10,19,0.15) 0%,rgba(7,10,19,0.4) 35%,rgba(7,10,19,0.96) 85%,#070a13 100%)}'
    + '.sp-hero-visual{display:none}'
    + '.sp-hero-card[data-sp-img="missing"] .sp-hero-visual{display:flex;position:absolute;inset:0;margin:auto;width:72px;height:72px;border-radius:18px;font-size:34px;background:var(--sp-tile,rgba(255,255,255,0.08));border:1px solid rgba(255,255,255,0.15);z-index:2;align-items:center;justify-content:center}'
    + '.sp-hero-info{position:absolute;left:0;right:0;bottom:0;z-index:2;display:flex;flex-direction:column;gap:5px;padding:50px 58px 64px;min-width:0;background:linear-gradient(180deg,transparent,rgba(7,10,19,0.85) 40%,rgba(7,10,19,0.98) 100%)}'
    + '.sp-hero-brand-row{display:flex;align-items:center;gap:8px;min-width:0}'
    + '.sp-hero-brand{flex:1;min-width:0;font-size:9.5px;font-weight:800;color:rgba(255,255,255,0.88);text-transform:uppercase;letter-spacing:0.8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 4px rgba(0,0,0,0.8)}'
    + '.sp-sponsored-pill{position:static;flex-shrink:0;font-size:7.5px;font-weight:900;letter-spacing:1.2px;text-transform:uppercase;color:var(--sp-accent,#06b6d4);background:rgba(7,10,19,0.82);border:1px solid color-mix(in srgb,var(--sp-accent,#06b6d4) 60%,transparent);padding:3px 9px;border-radius:999px;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 2px 8px rgba(0,0,0,0.5)}'
    + '.sp-hero-name{font-family:Outfit,sans-serif;font-weight:850;font-size:22px;color:#ffffff;line-height:1.1;letter-spacing:-0.02em;text-shadow:0 2px 14px rgba(0,0,0,0.85);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.sp-hero-meta{display:flex;align-items:center;gap:8px;font-size:10.5px;font-weight:700;color:#e2e8f0;text-shadow:0 1px 4px rgba(0,0,0,0.8)}'
    + '.sp-hero-cat{color:var(--sp-accent,#06b6d4);background:transparent;padding:0;border:0;font-weight:800}'
    + '.sp-hero-weight{color:#ffffff;font-weight:800;font-family:Outfit,sans-serif;display:inline-flex;align-items:center;gap:4px}'
    + '.sp-weight-ul{display:inline-flex;align-items:center;gap:2px;font-size:7.5px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:#051018;background:linear-gradient(135deg,#67e8f9,#22d3ee);border:1px solid rgba(103,232,249,0.6);padding:1px 6px;border-radius:99px;box-shadow:0 1px 3px rgba(0,0,0,0.4)}'
    + '.sp-weight-ul::before{content:"⚡"}'
    + '.sp-hero-why{max-width:36ch;font-size:10.5px;line-height:1.45;color:rgba(255,255,255,0.92);text-shadow:0 1px 4px rgba(0,0,0,0.8);display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
    + '.sp-hero-actions{display:flex;align-items:center;justify-content:flex-end;width:100%;margin-top:6px;min-height:44px}'
    + '.sp-hero-cta{margin-top:0;align-self:auto;min-height:44px;box-sizing:border-box;padding:8px 18px;color:#fff;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;border-radius:10px;background:linear-gradient(135deg,var(--sp-accent,#06b6d4),color-mix(in srgb,var(--sp-accent,#06b6d4) 75%,#000));box-shadow:0 4px 16px rgba(0,0,0,0.45);transition:all 0.2s ease;border:1px solid rgba(255,255,255,0.25);display:inline-flex;align-items:center;gap:6px;cursor:pointer;text-decoration:none}'
    + '.sp-hero-cta:hover{background:color-mix(in srgb,var(--sp-accent,#06b6d4) 85%,#fff);transform:translateY(-1px);box-shadow:0 8px 24px rgba(0,0,0,0.55)}'
    + '.sp-hero-cta:focus-visible{outline:2px solid var(--sp-accent,#06b6d4);outline-offset:2px}'
    + '.sp-nav-arrow{top:20px;transform:none;width:44px;height:56px;border:1px solid rgba(255,255,255,0.2);border-radius:14px;background:rgba(15,23,42,0.7);color:#ffffff;font-family:Arial,sans-serif;font-size:24px;font-weight:300;line-height:1;box-shadow:0 8px 24px rgba(0,0,0,0.5);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);position:absolute;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:all 0.25s cubic-bezier(0.4,0,0.2,1);z-index:3}'
    + '.sp-nav-arrow:hover{transform:scale(1.05);background:rgba(15,23,42,0.9);color:#ffffff;border-color:var(--sp-accent,#06b6d4);box-shadow:0 12px 32px rgba(0,0,0,0.6),0 0 16px color-mix(in srgb,var(--sp-accent,#06b6d4) 40%,transparent)}'
    + '.sp-nav-arrow:focus-visible{outline:2px solid var(--sp-accent,#06b6d4);outline-offset:2px}'
    + '.sp-nav-prev{left:10px}.sp-nav-next{right:10px}'
    + '.sp-carousel-dots{left:50%;right:auto;bottom:10px;transform:translateX(-50%);gap:0;position:absolute;display:flex;z-index:3}'
    + '.sp-carousel-dot{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;background:transparent;box-shadow:none;border-radius:50%;border:none;cursor:pointer}'
    + '.sp-carousel-dot span{display:block;width:8px;height:8px;background:rgba(255,255,255,0.45);border-radius:50%;box-shadow:0 1px 4px rgba(0,0,0,0.5);transition:all 0.2s ease}'
    + '.sp-carousel-dot--active{width:44px;background:transparent}'
    + '.sp-carousel-dot--active span{width:22px;border-radius:99px;background:var(--sp-accent,#06b6d4);box-shadow:0 0 12px var(--sp-accent,#06b6d4)}'
    + '.sp-hero-transitioning .sp-hero-info,.sp-hero-transitioning .sp-hero-img{opacity:0}'
    + '.sp-carousel-pause-hint{bottom:14px;left:14px;position:absolute;z-index:3;font-size:8px;font-weight:600;color:rgba(255,255,255,0.85);opacity:0;transition:opacity 0.2s ease;pointer-events:none;background:rgba(7,10,19,0.7);padding:2px 8px;border-radius:99px;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.15)}'
    + '.sp-hero-card.sp-hero-paused .sp-carousel-pause-hint{opacity:0.95}'
    + '@media (max-width:420px){.sp-hero-card{min-height:286px}.sp-hero-info{padding-left:52px;padding-right:52px;padding-bottom:62px}.sp-hero-name{font-size:18px}.sp-hero-why{max-width:30ch}.sp-carousel-pause-hint{display:none}.sp-nav-prev{left:7px}.sp-nav-next{right:7px}}'
    + '@media (prefers-reduced-motion:reduce){.sp-hero-card:hover{transform:none}.sp-hero-card:hover .sp-hero-img{transform:scale(1.01)}.sp-hero-info,.sp-hero-img{transition:none!important}}';

  var SPONSORS = [
    {
      id: 'hyperlite-ultamid-2',
      name: 'UltaMid 2',
      brand: 'Hyperlite Mountain Gear',
      emoji: '⛺',
      why: 'Multi-season DCF shelter engineered for storm + snow load.',
      weight: '680g',
      category: 'Shelter',
      url: 'https://www.hyperlitemountaingear.com/products/ultamid-2-ultralight-pyramid-tent',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1e293b 40%, #1a2332 100%)',
      accent: '#3b82f6',
      image: 'https://cdn.shopify.com/s/files/1/3004/4846/products/hyperlite-mountain-gear-shelters-ultamid-2-ultralight-pyramid-tent-white-29737452896301.jpg?v=1649241638',
      alt: 'Hyperlite Mountain Gear UltaMid 2 ultralight pyramid tent'
    },
    {
      id: 'therm-a-rest-xlite',
      name: 'NeoAir XLite NXT',
      brand: 'Therm-a-Rest',
      emoji: '🛏️',
      why: 'Industry-standard inflatable pad — 4-season warmth at 354g.',
      weight: '354g',
      category: 'Sleep System',
      url: 'https://cascadedesigns.com/products/neoair-xlite-nxt-sleeping-pad',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1c2a1f 40%, #1a2321 100%)',
      accent: '#10b981',
      image: 'https://cdn.shopify.com/s/files/1/0574/0642/3174/files/11627_thermarest_neoair_xlite_nxt_solarflare_regular_angle.jpg?v=1724820257',
      alt: 'Therm-a-Rest NeoAir XLite NXT sleeping pad'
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
      image: 'https://senchidesigns.com/cdn/shop/files/A60-HD-SMOKE.jpg',
      alt: 'Senchi Designs Alpha Direct 60 Hoodie'
    },
    {
      id: 'msr-pocketrocket-deluxe',
      name: 'PocketRocket Deluxe',
      brand: 'MSR',
      emoji: '🍳',
      why: 'Compact canister stove that performs in cold + low fuel conditions.',
      weight: '83g',
      category: 'Cookware',
      url: 'https://cascadedesigns.com/products/pocketrocket-deluxe-stove',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #2a1f1a 40%, #231f1a 100%)',
      accent: '#f59e0b',
      image: 'https://cdn.shopify.com/s/files/1/0574/0642/3174/files/10955_msr_pocketrocketdeluxe_1.jpg?v=1724820261',
      alt: 'MSR PocketRocket Deluxe camping stove'
    },
    {
      id: 'zpacks-plex-sol',
      name: 'Plex Solo Tent',
      brand: 'Zpacks',
      emoji: '🏕️',
      why: 'Lightest 3-season shelter under 600g for fast-and-light trips.',
      weight: '538g',
      category: 'Shelter',
      url: 'https://zpacks.com/products/plex-solo-tent',
      gradient: 'linear-gradient(135deg, #0f172a 0%, #1a2a2e 40%, #15232a 100%)',
      accent: '#06b6d4',
      image: 'https://cdn.shopify.com/s/files/1/0004/4652/9572/files/Zpacks-PlexSolo-3-olive_9e01fdef-7d9d-409e-9b0a-7cd05579b355.webp?v=1759761933',
      alt: 'Zpacks Plex Solo ultralight tent'
    }
  ];

  // ── Active timers per slot (keyed by a data attr) ──
  var _timers = {};

  function _esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Only allow the external HTTPS links used by sponsor data. */
  function _safeUrl(value) {
    var url = String(value || '').trim();
    return /^https:\/\//i.test(url) ? url : '';
  }

  function _sponsorAriaLabel(s) {
    return 'View ' + String(s.name || 'sponsored gear') + ' at ' + String(s.brand || 'the sponsor');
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

        '<div class="sp-hero-card" data-sp-img="' + (_safeUrl(s.image) ? 'present' : 'missing') + '" style="' + _spVars(s) + '">' +
          '<div class="sp-hero-img-wrap"><img class="sp-hero-img"' + (s.image ? ' src="' + _esc(_safeUrl(s.image)) + '"' : '') + ' alt="' + _esc(s.alt || s.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer"></div>' +
          '<div class="sp-hero-overlay" aria-hidden="true"></div>' +
          // ── Overlay arrows ──
          '<button type="button" class="sp-nav-arrow sp-nav-prev" aria-label="Previous slide">‹</button>' +
          '<button type="button" class="sp-nav-arrow sp-nav-next" aria-label="Next slide">›</button>' +

          // Fallback visual remains available when a sponsor has no image;
          // with a photo present it is deliberately hidden so the image leads.
          '<div class="sp-hero-visual" aria-hidden="true">' + s.emoji + '</div>' +

          // ── Caption / info layer ──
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
            '<div class="sp-hero-actions">' +
              '<a class="sp-hero-cta" href="' + _esc(_safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer nofollow" aria-label="' + _esc(_sponsorAriaLabel(s)) + '"><span data-i18n="sponsorSlideshow.cta">Shop Now</span> ↗</a>' +
            '</div>' +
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
    var mini = heroCard.parentNode && heroCard.parentNode.parentNode && heroCard.parentNode.parentNode.querySelector('.sp-mini');
    if (mini) {
      mini.style.setProperty('--sp-accent', s.accent || '#06b6d4');
      mini.style.setProperty('--sp-grad', s.gradient || '');
      mini.style.setProperty('--sp-tile', 'rgba(' + _hexRgb(s.accent) + ',0.10)');
      var miniName = mini.querySelector('.sp-mini-name');
      if (miniName) miniName.textContent = s.name;
      var miniBrand = mini.querySelector('.sp-mini-brand');
      if (miniBrand) miniBrand.textContent = s.brand;
    }
    // Swap the staged photo while keeping the element available for later slides.
    var img = heroCard.querySelector('.sp-hero-img');
    if (img) {
      var imageUrl = _safeUrl(s.image);
      if (imageUrl) {
        img.src = imageUrl;
        img.alt = s.alt || s.name || '';
        heroCard.setAttribute('data-sp-img', 'present');
      } else {
        img.removeAttribute('src');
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
    if (wEl) wEl.innerHTML = (_isUl(s.weight) ? '<span class="sp-weight-ul">UL</span>' : '') + _esc(s.weight);
    var whyEl = heroCard.querySelector('.sp-hero-why');
    if (whyEl) whyEl.textContent = s.why;
    var cta = heroCard.querySelector('.sp-hero-cta');
    if (cta) {
      cta.href = _safeUrl(s.url);
      cta.setAttribute('aria-label', _sponsorAriaLabel(s));
    }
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

  /** Hide a broken photo and reveal the product-icon fallback. */
  function _wireImageFallback(wrapperEl) {
    var heroCard = wrapperEl && wrapperEl.querySelector('.sp-hero-card');
    var img = heroCard && heroCard.querySelector('.sp-hero-img');
    if (!heroCard || !img) return;
    img.addEventListener('error', function () {
      heroCard.setAttribute('data-sp-img', 'missing');
      img.removeAttribute('src');
    });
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
      _wireImageFallback(wrapper);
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
