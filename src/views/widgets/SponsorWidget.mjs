/**
 * SponsorWidget.mjs — Dashboard "Sponsored Gear" v2 Compact Widget.
 * =================================================================
 *
 * v2 1:1 Mockup-Matched Compact Showcase:
 *   - The product element is the star: dedicated, illuminated stage with
 *     pedestal drop-shadow and ambient brand glow (zero dark gradient overlays).
 *   - Category pill, Ultralight spark badge, and direct secure CTA link.
 *   - Clean 1:1 mockup match without in-card carousel arrows or dot overlays.
 *   - Auto-rotates featured items every 60s (with pause on hover/focus).
 *   - Tapping/clicking the widget opens the SponsorFullWidget in the right panel.
 *   - Backward-compatible with BaseWidget header and mini-preview.
 *
 * Mount contract (SRP, mirrors sibling widgets + DashboardView.mjs):
 *   window.mountSponsorWidget(slotEl, props) → fills slot.innerHTML
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountSponsorWidget(slotEl)    → clears slot + stops timer
 *
 * Conventions:
 *   - Real ESM module with window bridge assignments for legacy callers.
 */

'use strict';

// ── Self-contained widget CSS matching v2 mockup design system ─────
var SPONSOR_CSS = ''
  + '.sp-compact-card{--item-accent:#06b6d4;position:relative;width:100%;box-sizing:border-box;min-height:302px;background:linear-gradient(160deg,#1a2236 0%,#111827 100%);border:1px solid rgba(255,255,255,0.12);border-top:2px solid var(--item-accent,#06b6d4);border-radius:var(--radius-lg,18px);padding:16px 18px 18px;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 16px 40px rgba(0,0,0,0.6),0 0 24px color-mix(in srgb,var(--item-accent,#06b6d4) 8%,transparent);overflow:hidden;transition:all 0.3s cubic-bezier(0.4,0,0.2,1);cursor:pointer}'
  + '.sp-compact-card:hover{transform:translateY(-2px);border-color:var(--item-accent,#06b6d4);box-shadow:0 20px 48px rgba(0,0,0,0.75),0 0 32px color-mix(in srgb,var(--item-accent,#06b6d4) 25%,transparent)}'
  + '.sp-compact-top{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;gap:8px}'
  + '.sp-compact-brand{font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.8px;color:var(--item-accent,#06b6d4);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.widget-sponsor-badge{font-size:7px;font-weight:900;letter-spacing:1.2px;text-transform:uppercase;color:var(--item-accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid color-mix(in srgb,var(--item-accent,#06b6d4) 35%,transparent);padding:2px 6px;border-radius:99px;flex-shrink:0}'
  + '.widget-dev-badge{display:inline-flex;align-items:center;margin-left:6px;padding:2px 6px;border-radius:999px;font-size:9px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:#fff;background:linear-gradient(135deg,#9b59b6,#6c5ce7);border:1px solid rgba(255,255,255,0.18);vertical-align:middle;line-height:1.2}'
  + '.sp-compact-stage{position:relative;width:100%;height:140px;background:linear-gradient(180deg,rgba(255,255,255,0.025) 0%,rgba(0,0,0,0.35) 100%);border:1px solid rgba(255,255,255,0.07);border-radius:var(--radius-md,12px);display:flex;align-items:center;justify-content:center;margin-bottom:12px;overflow:hidden}'
  + '.sp-compact-ambient-glow{position:absolute;width:120px;height:120px;border-radius:50%;background:var(--item-accent,#06b6d4);opacity:0.3;filter:blur(32px);pointer-events:none;transition:background 0.3s ease}'
  + '.sp-compact-pedestal{position:absolute;bottom:12px;width:60%;height:10px;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,0.85) 0%,transparent 70%);border-radius:50%;filter:blur(3px);z-index:1}'
  + '.sp-compact-photo{position:relative;z-index:2;max-width:88%;max-height:115px;object-fit:contain;filter:drop-shadow(0 10px 18px rgba(0,0,0,0.8));transition:transform 0.4s cubic-bezier(0.2,0.8,0.2,1)}'
  + '.sp-compact-card[data-sp-img="missing"] .sp-compact-photo{display:none}'
  + '.sp-compact-visual{display:none}'
  + '.sp-compact-card[data-sp-img="missing"] .sp-compact-visual{display:flex;position:relative;z-index:2;font-size:42px;align-items:center;justify-content:center;filter:drop-shadow(0 4px 12px rgba(0,0,0,0.6))}'
  + '.sp-compact-card:hover .sp-compact-photo{transform:scale(1.07) translateY(-3px);filter:drop-shadow(0 14px 24px rgba(0,0,0,0.95))}'
  + '.sp-compact-body{display:flex;flex-direction:column;gap:4px;min-width:0}'
  + '.sp-compact-name{font-family:Sora,sans-serif;font-size:17px;font-weight:800;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;margin:0}'
  + '.sp-compact-why{font-size:11px;color:#94a3b8;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0 0 10px;min-height:32px}'
  + '.sp-compact-footer{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:8px;border-top:1px solid rgba(255,255,255,0.08)}'
  + '.sp-category-pill{font-size:8px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;padding:2px 7px;border-radius:99px;background:rgba(10,15,25,0.85);border:1px solid rgba(255,255,255,0.12);color:#f8fafc;white-space:nowrap}'
  + '.sp-weight-pill{font-family:Sora,sans-serif;font-size:9.5px;font-weight:900;color:#fff;background:rgba(10,15,25,0.85);border:1px solid rgba(255,255,255,0.15);padding:2px 7px;border-radius:99px;display:inline-flex;align-items:center;gap:3px;white-space:nowrap}'
  + '.sp-weight-pill .ul-spark{color:#38bdf8;font-size:7.5px;font-weight:900;background:rgba(6,182,212,0.2);padding:1px 4px;border-radius:3px}'
  + '.btn-shop-cta{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:6px;background:linear-gradient(135deg,var(--item-accent,#06b6d4),color-mix(in srgb,var(--item-accent,#06b6d4) 75%,#000));color:#fff;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;text-decoration:none;padding:7px 14px;min-height:32px;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,255,255,0.25);box-shadow:0 4px 14px rgba(0,0,0,0.4);transition:all 0.2s ease;cursor:pointer}'
  + '.btn-shop-cta:hover{transform:translateY(-1px);box-shadow:0 8px 20px color-mix(in srgb,var(--item-accent,#06b6d4) 35%,transparent);filter:brightness(1.1)}'
  + '.btn-shop-cta:focus-visible{outline:2px solid var(--item-accent,#06b6d4);outline-offset:2px}'
  
  + '.sp-compact-transitioning .sp-compact-body,.sp-compact-transitioning .sp-compact-stage{opacity:0}'
  + '@media (max-width:420px){.sp-compact-card{min-height:286px}.sp-compact-name{font-size:16px}.sp-compact-why{max-width:30ch}}'
  + '@media (prefers-reduced-motion:reduce){.sp-compact-card:hover{transform:none}.sp-compact-card:hover .sp-compact-photo{transform:none}.sp-compact-body,.sp-compact-stage{transition:none!important}}';

var SPONSORS = [
  {
    id: 'hyperlite-ultamid-2',
    name: 'UltaMid 2 Pyramid Tent',
    brand: 'Hyperlite Mountain Gear',
    category: 'Shelter',
    emoji: '⛺',
    weight: '680g',
    isUl: false,
    tempRating: '4-Season Storm',
    material: 'DCF8 Dyneema Composite',
    capacity: '1–2 Person',
    why: 'Bombproof pyramid architecture designed to shrug off severe alpine winds and heavy snow loads while remaining sub-kilo.',
    price: '$799',
    accent: '#38bdf8',
    image: 'https://cdn.shopify.com/s/files/1/3004/4846/products/hyperlite-mountain-gear-shelters-ultamid-2-ultralight-pyramid-tent-white-29737452896301.jpg?v=1649241638',
    url: 'https://www.hyperlitemountaingear.com/products/ultamid-2-ultralight-pyramid-tent',
    alt: 'Hyperlite Mountain Gear UltaMid 2 ultralight pyramid tent'
  },
  {
    id: 'therm-a-rest-xlite',
    name: 'NeoAir XLite NXT',
    brand: 'Therm-a-Rest',
    category: 'Sleep',
    emoji: '🛏️',
    weight: '354g',
    isUl: true,
    tempRating: '4.5 R-Value (All-Season)',
    material: '30D High Tenacity Ripstop',
    capacity: 'Regular (183cm)',
    why: 'The gold standard in ultralight sleep systems: 83% quieter than previous iterations with a 4.5 R-value at just 354 grams.',
    price: '$210',
    accent: '#10b981',
    image: 'https://cdn.shopify.com/s/files/1/0574/0642/3174/files/11627_thermarest_neoair_xlite_nxt_solarflare_regular_angle.jpg?v=1724820257',
    url: 'https://cascadedesigns.com/products/neoair-xlite-nxt-sleeping-pad',
    alt: 'Therm-a-Rest NeoAir XLite NXT sleeping pad'
  },
  {
    id: 'senchi-alpha-60-hoodie',
    name: 'Alpha Direct 60 Hoodie',
    brand: 'Senchi Designs',
    category: 'Active Insulation',
    emoji: '🧥',
    weight: '173g',
    isUl: true,
    tempRating: 'Active 2°C – 15°C',
    material: 'Polartec® Alpha Direct 60',
    capacity: 'Athletic Fit',
    why: 'Maximum warmth-to-weight loft that dumps sweat instantly on uphill climbs and pairs under a wind shell for static warmth.',
    price: '$120',
    accent: '#a78bfa',
    image: 'https://senchidesigns.com/cdn/shop/files/A60-HD-SMOKE.jpg',
    url: 'https://senchidesigns.com/products/alpha-direct-60-hoodie',
    alt: 'Senchi Designs Alpha Direct 60 Hoodie'
  },
  {
    id: 'msr-pocketrocket-deluxe',
    name: 'PocketRocket Deluxe',
    brand: 'MSR',
    category: 'Cookware',
    emoji: '🍳',
    weight: '83g',
    isUl: true,
    tempRating: 'Down to -5°C Regulated',
    material: 'Titanium & Alloy',
    capacity: 'Canister Burner',
    why: 'Pressure-regulated burner maintains rapid boil times in cold weather and low fuel canisters with a push-start piezo igniter.',
    price: '$85',
    accent: '#f59e0b',
    image: 'https://cdn.shopify.com/s/files/1/0574/0642/3174/files/10955_msr_pocketrocketdeluxe_1.jpg?v=1724820261',
    url: 'https://cascadedesigns.com/products/pocketrocket-deluxe-stove',
    alt: 'MSR PocketRocket Deluxe camping stove'
  },
  {
    id: 'zpacks-plex-sol',
    name: 'Plex Solo Tent',
    brand: 'Zpacks',
    category: 'Shelter',
    emoji: '🏕️',
    weight: '538g',
    isUl: true,
    tempRating: '3-Season Fastpack',
    material: '0.55 oz Dyneema® DCF',
    capacity: '1 Person Ultralight',
    why: 'Single-trekking-pole pitch shelter weighing barely half a kilogram. Uncompromising weather protection for thru-hikers.',
    price: '$599',
    accent: '#06b6d4',
    image: 'https://cdn.shopify.com/s/files/1/0004/4652/9572/files/Zpacks-PlexSolo-3-olive_9e01fdef-7d9d-409e-9b0a-7cd05579b355.webp?v=1759761933',
    url: 'https://zpacks.com/products/plex-solo-tent',
    alt: 'Zpacks Plex Solo ultralight tent'
  }
];

var _timers = {};

function _esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _safeUrl(value) {
  var url = String(value || '').trim();
  return /^https:\/\//i.test(url) ? url : '';
}

function _sponsorField(s, field, fallback) {
  var id = s && s.id ? String(s.id) : '';
  var k = 'sponsor.item.' + id + '.' + field;
  try {
    if (typeof window !== 'undefined' && window.globalT) {
      var v = window.globalT(k, fallback);
      if (v && v !== k) return v;
    }
  } catch (_) {}
  return fallback;
}

function _sponsorAriaLabel(s) {
  return 'View ' + String(s.name || 'sponsored gear') + ' at ' + String(s.brand || 'the sponsor');
}

function _getWeightGrams(weight) {
  var s = String(weight == null ? '' : weight);
  var m = s.match(/(\d+(?:\.\d+)?)/);
  if (!m) return 0;
  var n = parseFloat(m[1]);
  if (/kg/i.test(s)) return n * 1000;
  return n;
}

function _isUl(s) {
  if (typeof s.isUl === 'boolean') return s.isUl;
  var grams = _getWeightGrams(s.weight);
  return grams > 0 && grams < 500;
}

function _buildHtml(slotIdx) {
  slotIdx = typeof slotIdx === 'number' ? slotIdx : 0;
  var s = SPONSORS[slotIdx] || SPONSORS[0];

  var titleText = 'Sponsored Gear';
  try {
    var locale = (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('td_locale')) || 'en';
    var entry = window.i18nDict && window.i18nDict['widget.title.sponsoredGear'];
    if (entry && typeof entry === 'object') titleText = entry[locale] || entry.en || titleText;
    else if (typeof entry === 'string') titleText = entry;
  } catch (_) {}
  var h = window.BaseWidget.header('💎', titleText + ' <span class="widget-dev-badge" aria-label="' + ((window.globalT&&window.globalT('common.devOnly')!=='common.devOnly')?window.globalT('common.devOnly'):'Developer only') + '">DEV ONLY</span>', null, { titleId: 'sponsor-title' });

  var miniPreview = '<div class="widget-mini-preview sp-mini" style="--item-accent:' + _esc(s.accent || '#06b6d4') + ';">' +
    '<div class="sp-mini-ico" aria-hidden="true"><svg class="ul-ico-svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M6 3h12l4 6-10 12L2 9l4-6z"></path><path d="M11 3 8 9l4 12 4-12-3-6"></path><path d="M2 9h20"></path></svg></div>' +
    '<div class="sp-mini-name">' + _esc(s.name) + '</div>' +
    '<div class="sp-mini-brand">' + _esc(s.brand) + '</div>' +
  '</div>';

  var body =
    '<div class="sp-compact-card" id="compact-card" data-sp-index="' + slotIdx + '" data-sp-img="' + (_safeUrl(s.image) ? 'present' : 'missing') + '" style="--item-accent:' + _esc(s.accent || '#06b6d4') + ';" role="region" aria-label="' + _esc((window.globalT&&window.globalT('widget.sponsor.recommendationAria')!=='widget.sponsor.recommendationAria')?window.globalT('widget.sponsor.recommendationAria'):'Sponsored gear recommendation') + '">' +
      '<div>' +
        '<div class="sp-compact-top">' +
          '<span class="sp-compact-brand">' + _esc(s.brand) + '</span>' +
          '<span class="widget-sponsor-badge" data-i18n="sponsorSlideshow.pill">SPONSORED</span>' +
        '</div>' +

        '<!-- Dedicated Product Stage -->' +
        '<div class="sp-compact-stage">' +
          '<div class="sp-compact-ambient-glow" style="background:' + _esc(s.accent || '#06b6d4') + '" aria-hidden="true"></div>' +
          '<div class="sp-compact-pedestal" aria-hidden="true"></div>' +
          '<img class="sp-compact-photo"' + (s.image ? ' src="' + _esc(_safeUrl(s.image)) + '"' : '') + ' alt="' + _esc(s.alt || s.name) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" />' +
          '<div class="sp-compact-visual" aria-hidden="true">' + (s.emoji || '💎') + '</div>' +
        '</div>' +

        '<div class="sp-compact-body">' +
          '<h4 class="sp-compact-name">' + _esc(s.name) + '</h4>' +
          '<p class="sp-compact-why">' + _esc(_sponsorField(s, 'why', s.why)) + '</p>' +
        '</div>' +
      '</div>' +

      '<div class="sp-compact-footer">' +
        '<div style="display:flex; align-items:center; gap:6px;">' +
          '<span class="sp-category-pill">' + (s.emoji ? s.emoji + ' ' : '') + _esc(_sponsorField(s, 'category', s.category)) + '</span>' +
          '<span class="sp-weight-pill">' +
            (_isUl(s) ? '<span class="ul-spark">UL</span> ' : '') +
            _esc(s.weight) +
          '</span>' +
        '</div>' +
        '<a class="btn-shop-cta" href="' + _esc(_safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer nofollow" aria-label="' + _esc(_sponsorAriaLabel(s)) + '">' +
          '<span>' + _esc(((window.globalT && window.globalT('widget.sponsor.shopPrice') !== 'widget.sponsor.shopPrice') ? window.globalT('widget.sponsor.shopPrice') : 'Shop {price} ↗').replace('{price}', (s.price || ''))) + '</span>' +
        '</a>' +
      '</div>' +
    '</div>';

  return '<style>' + SPONSOR_CSS + '</style>' + window.BaseWidget.container(h + miniPreview + body, 'sponsor-widget', {
    labelledBy: 'sponsor-title',
    style: 'cursor:pointer;'
  });
}

function _applySlideContent(cardEl, s) {
  cardEl.style.setProperty('--item-accent', s.accent || '#06b6d4');

  var mini = cardEl.parentNode && cardEl.parentNode.querySelector('.sp-mini');
  if (mini) {
    mini.style.setProperty('--item-accent', s.accent || '#06b6d4');
    var miniName = mini.querySelector('.sp-mini-name');
    if (miniName) miniName.textContent = s.name;
    var miniBrand = mini.querySelector('.sp-mini-brand');
    if (miniBrand) miniBrand.textContent = s.brand;
  }

  var img = cardEl.querySelector('.sp-compact-photo');
  if (img) {
    var imageUrl = _safeUrl(s.image);
    if (imageUrl) {
      img.src = imageUrl;
      img.alt = s.alt || s.name || '';
      cardEl.setAttribute('data-sp-img', 'present');
    } else {
      img.removeAttribute('src');
      cardEl.setAttribute('data-sp-img', 'missing');
    }
  }
  var visual = cardEl.querySelector('.sp-compact-visual');
  if (visual) visual.textContent = s.emoji || '💎';
  var brandEl = cardEl.querySelector('.sp-compact-brand');
  if (brandEl) brandEl.textContent = s.brand;
  var nameEl = cardEl.querySelector('.sp-compact-name');
  if (nameEl) nameEl.textContent = s.name;
  var catEl = cardEl.querySelector('.sp-category-pill');
  if (catEl) catEl.textContent = (s.emoji ? s.emoji + ' ' : '') + _sponsorField(s, 'category', s.category);
  var wEl = cardEl.querySelector('.sp-weight-pill');
  if (wEl) wEl.innerHTML = (_isUl(s) ? '<span class="ul-spark">UL</span> ' : '') + _esc(s.weight);
  var whyEl = cardEl.querySelector('.sp-compact-why');
  if (whyEl) whyEl.textContent = _sponsorField(s, 'why', s.why);
  var cta = cardEl.querySelector('.btn-shop-cta');
  if (cta) {
    cta.href = _safeUrl(s.url);
    cta.setAttribute('aria-label', _sponsorAriaLabel(s));
    var _shopLabel = ((window.globalT && window.globalT('widget.sponsor.shopPrice') !== 'widget.sponsor.shopPrice') ? window.globalT('widget.sponsor.shopPrice') : 'Shop {price} ↗').replace('{price}', (s.price || ''));
    var ctaSpan = cta.querySelector('span');
    if (ctaSpan) ctaSpan.textContent = _shopLabel;
    else cta.textContent = _shopLabel;
  }
  var glow = cardEl.querySelector('.sp-compact-ambient-glow');
  if (glow) glow.style.background = s.accent || '#06b6d4';
}

function _slideTo(cardEl, newIdx) {
  var total = SPONSORS.length;
  if (total === 0 || !cardEl) return 0;
  newIdx = ((newIdx % total) + total) % total;
  var s = SPONSORS[newIdx];
  if (!s) return 0;

  cardEl.setAttribute('data-sp-index', String(newIdx));

  var prefersReduced = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) {
    _applySlideContent(cardEl, s);
    return newIdx;
  }

  cardEl.classList.add('sp-compact-transitioning');
  setTimeout(function () {
    _applySlideContent(cardEl, s);
    cardEl.classList.remove('sp-compact-transitioning');
  }, 180);

  return newIdx;
}

function _startTimer(cardEl, slotKey) {
  _stopTimer(slotKey);
  if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  _timers[slotKey] = setInterval(function () {
    if (!cardEl || !cardEl.isConnected) {
      _stopTimer(slotKey);
      return;
    }
    var cur = parseInt(cardEl.getAttribute('data-sp-index') || '0', 10);
    _slideTo(cardEl, cur + 1);
  }, 60000);
}

function _stopTimer(slotKey) {
  if (_timers[slotKey]) {
    clearInterval(_timers[slotKey]);
    delete _timers[slotKey];
  }
}

function _wireImageFallback(cardEl) {
  var img = cardEl && cardEl.querySelector('.sp-compact-photo');
  if (!cardEl || !img) return;
  img.addEventListener('error', function () {
    cardEl.setAttribute('data-sp-img', 'missing');
    img.removeAttribute('src');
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

function _wireEvents(slotEl, cardEl, slotKey) {
  if (!cardEl) return;

  // Open right panel SponsorFullWidget on tap/click
  cardEl.addEventListener('click', function (e) {
    if (e.target && (e.target.closest('a') || e.target.closest('button'))) return;
    if (typeof window !== 'undefined' && typeof window.globalShowPanel === 'function') {
      try { window.globalShowPanel('sponsor'); } catch (_) {}
    }
  });

  function pause() {
    _stopTimer(slotKey);
  }
  function resume() {
    _startTimer(cardEl, slotKey);
  }
  cardEl.addEventListener('mouseenter', pause);
  cardEl.addEventListener('mouseleave', resume);
  cardEl.addEventListener('focusin', pause);
  cardEl.addEventListener('focusout', resume);
}

function mountSponsorWidget(slotEl, props) {
  props = props || {};
  if (!slotEl) return;
  var locale = props.locale || detectLocale();
  var slotKey = slotEl.getAttribute('data-sp-slot-key') || slotEl.id || ('sp-compact-' + Math.random().toString(36).slice(2, 8));
  if (!slotEl.hasAttribute('data-sp-slot-key')) {
    slotEl.setAttribute('data-sp-slot-key', slotKey);
  }

  var html = _buildHtml(0);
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

  // Open the Sponsor full panel on tap — wired here instead of an inline
  // onclick attribute (no inline handlers, AGENTS.md §3.6 / audit 4.1).
  var sponsorRoot = slotEl.querySelector('.sponsor-widget');
  if (sponsorRoot) {
    sponsorRoot.addEventListener('click', function () {
      if (typeof window.globalShowPanel === 'function') window.globalShowPanel('sponsor');
    });
  }

  var card = slotEl.querySelector('.sp-compact-card');
  if (card) {
    _wireImageFallback(card);
    _wireEvents(slotEl, card, slotKey);
    _startTimer(card, slotKey);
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

export { mountSponsorWidget, unmountSponsorWidget };
