/**
 * SponsorFullWidget.mjs — Right-Panel Inspector "Sponsored Gear" Hero Spotlight Widget.
 * ====================================================================================
 *
 * v2 Split-Stage Showcase:
 *   - Dedicated left/top product stage with illuminated pedestal & ambient glow.
 *   - Right editorial column with brand header, product name, pitch, specs matrix,
 *     direct "Shop Now ↗" CTA, and "➕ Add to Closet" button.
 *   - Infinite looping carousel with arrows and dot indicators.
 *
 * Mount contract (SRP, mirrors sibling inspector widgets):
 *   window.mountSponsorFull(slotEl, props) → fills slot.innerHTML
 *   window.unmountSponsorFull(slotEl)      → clears slot + stops timer
 */

'use strict';

var SPONSOR_FULL_CSS = ''
  + '.sp-full-widget{position:relative;width:100%;box-sizing:border-box}'
  + '.sp-full-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}'
  + '.sp-full-title-wrap{display:flex;align-items:center;gap:8px}'
  + '.sp-full-ico{font-size:18px}'
  + '.sp-full-title{font-family:Sora,sans-serif;font-weight:800;font-size:16px;color:#fff;display:inline-flex;align-items:center;flex-wrap:wrap;gap:6px}'
  + '.at-insp-dev-badge{display:inline-flex;align-items:center;padding:2px 6px;border-radius:999px;font-size:9px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:#fff;background:linear-gradient(135deg,#9b59b6,#6c5ce7);border:1px solid rgba(255,255,255,0.18);line-height:1.2}'
  + '.sp-full-spotlight-card{--item-accent:#06b6d4;display:grid;grid-template-columns:1.15fr 1fr;gap:24px;background:linear-gradient(145deg,#0e1626 0%,#0a0e18 100%);border:1px solid rgba(255,255,255,0.12);border-top:2px solid var(--item-accent,#06b6d4);border-radius:18px;padding:20px;box-shadow:0 16px 44px rgba(0,0,0,0.65),0 0 24px color-mix(in srgb,var(--item-accent,#06b6d4) 15%,transparent);position:relative;overflow:hidden}'
  + '.sp-full-stage{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(180deg,rgba(255,255,255,0.03) 0%,rgba(0,0,0,0.35) 100%);border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:18px;min-height:280px;overflow:hidden}'
  + '.sp-full-glow{position:absolute;width:180px;height:180px;border-radius:50%;background:var(--item-accent,#06b6d4);opacity:0.28;filter:blur(44px);pointer-events:none}'
  + '.sp-full-pedestal{position:absolute;bottom:16px;width:70%;height:14px;background:radial-gradient(ellipse at 50% 50%,rgba(0,0,0,0.8) 0%,transparent 70%);border-radius:50%;filter:blur(4px);z-index:1}'
  + '.sp-full-photo-wrap{position:relative;z-index:2;width:100%;height:210px;display:flex;align-items:center;justify-content:center}'
  + '.sp-full-photo{max-width:95%;max-height:190px;object-fit:contain;filter:drop-shadow(0 12px 24px rgba(0,0,0,0.75));transition:transform 0.4s cubic-bezier(0.2,0.8,0.2,1)}'
  + '.sp-full-spotlight-card:hover .sp-full-photo{transform:scale(1.06) translateY(-3px);filter:drop-shadow(0 18px 32px rgba(0,0,0,0.9))}'
  + '.sp-full-badges{position:absolute;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:center;z-index:3}'
  + '.sp-full-pill{font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;padding:3px 8px;border-radius:99px;background:rgba(10,15,25,0.85);border:1px solid rgba(255,255,255,0.15);color:#f8fafc}'
  + '.sp-full-weight{font-family:Sora,sans-serif;font-size:10.5px;font-weight:900;color:#fff;background:rgba(10,15,25,0.85);border:1px solid rgba(255,255,255,0.18);padding:2px 8px;border-radius:99px;display:inline-flex;align-items:center;gap:3px}'
  + '.sp-full-spark{color:#38bdf8;font-size:8.5px;font-weight:900;background:rgba(6,182,212,0.2);padding:1px 4px;border-radius:3px}'
  + '.sp-full-info{display:flex;flex-direction:column;justify-content:space-between;min-width:0;z-index:1}'
  + '.sp-full-brand-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px}'
  + '.sp-full-brand{font-size:10.5px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:var(--item-accent,#06b6d4)}'
  + '.sp-full-name{font-family:Sora,sans-serif;font-size:22px;font-weight:900;color:#fff;line-height:1.15;letter-spacing:-0.02em;margin-bottom:6px}'
  + '.sp-full-pitch{font-size:12px;color:#94a3b8;line-height:1.5;margin-bottom:12px}'
  + '.sp-full-specs{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-bottom:16px}'
  + '.sp-full-spec-box{background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);border-radius:6px;padding:5px 7px;display:flex;flex-direction:column;gap:1px}'
  + '.sp-full-spec-lbl{font-size:7.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:#64748b}'
  + '.sp-full-spec-val{font-size:11px;font-weight:750;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
  + '.sp-full-actions{display:flex;align-items:center;gap:8px;margin-top:auto;flex-wrap:wrap}'
  + '.sp-full-cta{flex:1 1 130px;display:inline-flex;align-items:center;justify-content:center;gap:6px;background:linear-gradient(135deg,var(--item-accent,#06b6d4),color-mix(in srgb,var(--item-accent,#06b6d4) 75%,#000));color:#fff;font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;text-decoration:none;padding:9px 14px;border-radius:9px;border:1px solid rgba(255,255,255,0.25);box-shadow:0 4px 14px rgba(0,0,0,0.4);transition:all 0.2s ease;cursor:pointer}'
  + '.sp-full-cta:hover{transform:translateY(-1px);filter:brightness(1.1);box-shadow:0 6px 18px color-mix(in srgb,var(--item-accent,#06b6d4) 35%,transparent)}'
  + '.sp-full-btn-icon{display:inline-flex;align-items:center;justify-content:center;gap:5px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);color:#94a3b8;font-size:10.5px;font-weight:700;padding:8px 11px;border-radius:9px;cursor:pointer;transition:all 0.15s ease}'
  + '.sp-full-btn-icon:hover{background:rgba(255,255,255,0.1);border-color:var(--item-accent,#06b6d4);color:#fff;transform:translateY(-1px)}'
  + '.sp-full-nav-btn{width:32px;height:38px;border-radius:9px;border:1px solid rgba(255,255,255,0.15);background:rgba(13,19,31,0.85);color:#fff;font-size:18px;font-weight:300;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;transition:all 0.15s ease}'
  + '.sp-full-nav-btn:hover{background:rgba(24,34,54,0.95);border-color:var(--item-accent,#06b6d4);color:#38bdf8}'
  + '.sp-full-dots{display:flex;align-items:center;justify-content:center;gap:5px;margin-top:14px}'
  + '.sp-full-dot{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,0.3);border:none;padding:0;cursor:pointer;transition:all 0.2s ease}'
  + '.sp-full-dot.active{width:16px;border-radius:99px;background:var(--item-accent,#06b6d4);box-shadow:0 0 8px var(--item-accent,#06b6d4)}'
  + '@media (max-width:768px){.sp-full-spotlight-card{grid-template-columns:1fr;gap:16px;padding:16px}.sp-full-stage{min-height:220px}}';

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
    specs: {
      'Packed Size': '22 × 15 cm',
      'Area': '5.85 m²',
      'Pitch Time': 'Under 2 mins',
      'Stakes Req': '8 Minimum'
    }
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
    specs: {
      'Thickness': '7.6 cm',
      'Packed Size': '23 × 10 cm',
      'Valve': 'WingLock™ Rapid',
      'Included': 'Pump sack & repair'
    }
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
    specs: {
      'Breathability': 'Open Mesh',
      'Hood': 'Scuba Fit',
      'Bag': 'Wash Bag Included',
      'Made In': 'USA Small Batch'
    }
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
    specs: {
      'Boil Time': '1L in 3.3 min',
      'Regulator': 'Internal Pressure',
      'Ignition': 'Push Piezo',
      'Folded': '3.8 × 8.4 cm'
    }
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
    specs: {
      'Floor Width': '97 × 71 cm',
      'Pole Req': '1 × 132 cm Pole',
      'Packed Size': '15 × 30 cm',
      'Floor': '1.0 oz DCF Tub'
    }
  }
];

var _fullTimers = {};

function _esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function _safeUrl(value) {
  var url = String(value || '').trim();
  return /^https:\/\//i.test(url) ? url : '';
}

function _renderSlide(slotEl, idx) {
  var total = SPONSORS.length;
  if (total === 0) return;
  idx = ((idx % total) + total) % total;
  var s = SPONSORS[idx];
  if (!s) return;

  slotEl.setAttribute('data-sp-full-index', String(idx));

  var cardEl = slotEl.querySelector('#sp-full-card');
  if (!cardEl) return;
  cardEl.style.setProperty('--item-accent', s.accent);

  var specsHtml = '';
  if (s.specs) {
    for (var k in s.specs) {
      specsHtml += '<div class="sp-full-spec-box">' +
        '<span class="sp-full-spec-lbl">' + _esc(k) + '</span>' +
        '<span class="sp-full-spec-val">' + _esc(s.specs[k]) + '</span>' +
      '</div>';
    }
  }

  cardEl.innerHTML =
    '<div class="sp-full-stage">' +
      '<div class="sp-full-glow" style="background:' + s.accent + '"></div>' +
      '<div class="sp-full-pedestal"></div>' +
      '<div class="sp-full-badges">' +
        '<span class="sp-full-pill">' + s.emoji + ' ' + _esc(s.category) + '</span>' +
        '<span class="sp-full-weight">' +
          (s.isUl ? '<span class="sp-full-spark">⚡ UL</span>' : '') +
          _esc(s.weight) +
        '</span>' +
      '</div>' +
      '<div class="sp-full-photo-wrap">' +
        '<img class="sp-full-photo" src="' + _esc(_safeUrl(s.image)) + '" alt="' + _esc(s.name) + '" loading="lazy" />' +
      '</div>' +
    '</div>' +

    '<div class="sp-full-info">' +
      '<div>' +
        '<div class="sp-full-brand-row">' +
          '<span class="sp-full-brand">' + _esc(s.brand) + '</span>' +
          '<span class="sp-full-pill" style="color:' + s.accent + '; border-color:rgba(255,255,255,0.1);">SPONSORED</span>' +
        '</div>' +
        '<h3 class="sp-full-name">' + _esc(s.name) + '</h3>' +
        '<p class="sp-full-pitch">' + _esc(s.why) + '</p>' +
        '<div class="sp-full-specs">' +
          '<div class="sp-full-spec-box">' +
            '<span class="sp-full-spec-lbl">Rating</span>' +
            '<span class="sp-full-spec-val" style="color:' + s.accent + '">' + _esc(s.tempRating) + '</span>' +
          '</div>' +
          '<div class="sp-full-spec-box">' +
            '<span class="sp-full-spec-lbl">Material</span>' +
            '<span class="sp-full-spec-val">' + _esc(s.material) + '</span>' +
          '</div>' +
          specsHtml +
        '</div>' +
      '</div>' +

      '<div class="sp-full-actions">' +
        '<a class="sp-full-cta" href="' + _esc(_safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer nofollow">' +
          _esc(((window.globalT && window.globalT('widget.sponsor.shopAt') !== 'widget.sponsor.shopAt') ? window.globalT('widget.sponsor.shopAt') : 'Shop at {brand} ({price}) ↗').replace('{brand}', s.brand.split(' ')[0]).replace('{price}', s.price)) +
        '</a>' +
        '<button class="sp-full-btn-icon" type="button" onclick="window.__addSponsorToCloset && window.__addSponsorToCloset(\'' + _esc(s.id) + '\')" title="' + _esc((window.globalT && window.globalT('widget.sponsor.addToCloset') !== 'widget.sponsor.addToCloset') ? window.globalT('widget.sponsor.addToCloset') : 'Add to Closet') + '">' +
          '➕ ' + _esc((window.globalT && window.globalT('widget.sponsor.addToCloset') !== 'widget.sponsor.addToCloset') ? window.globalT('widget.sponsor.addToCloset') : 'Add to Closet') +
        '</button>' +
      '</div>' +
    '</div>';

  var dots = slotEl.querySelectorAll('.sp-full-dot');
  for (var d = 0; d < dots.length; d++) {
    dots[d].classList.toggle('active', d === idx);
  }
}

function _buildTemplate(idx) {
  idx = typeof idx === 'number' ? idx : 0;
  var total = SPONSORS.length;

  var dots = '';
  for (var d = 0; d < total; d++) {
    dots += '<button type="button" class="sp-full-dot' + (d === idx ? ' active' : '') + '" data-sp-full-dot="' + d + '" aria-label="' + _esc(((window.globalT&&window.globalT('common.slideN')!=='common.slideN')?window.globalT('common.slideN'):'Slide {n}').replace('{n}', String(d+1))) + '"></button>';
  }

  return '<style>' + SPONSOR_FULL_CSS + '</style>' +
    '<div class="sp-full-widget" data-panel-name="sponsor" id="at-insp-sponsor" role="region" aria-labelledby="at-insp-sponsor-title">' +
      '<div class="sp-full-head">' +
        '<div class="sp-full-title-wrap">' +
          '<span class="sp-full-ico" aria-hidden="true">💎</span>' +
          '<span class="sp-full-title" id="at-insp-sponsor-title"><span data-i18n="widget.title.sponsoredGear">Sponsored Gear</span> <span class="at-insp-dev-badge" aria-label="' + _esc(((window.globalT&&window.globalT('common.devOnly')!=='common.devOnly')?window.globalT('common.devOnly'):'Developer only')) + '">DEV ONLY</span></span>' +
        '</div>' +
        '<div style="display:flex; gap:6px;">' +
          '<button class="sp-full-nav-btn sp-full-prev" type="button" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.sponsor.prevItem', 'Previous sponsored item')) || 'Previous sponsored item')) + '">‹</button>' +
          '<button class="sp-full-nav-btn sp-full-next" type="button" aria-label="' + _esc(((typeof window !== 'undefined' && window.globalT && window.globalT('widget.sponsor.nextItem', 'Next sponsored item')) || 'Next sponsored item')) + '">›</button>' +
        '</div>' +
      '</div>' +
      '<div class="sp-full-spotlight-card" id="sp-full-card"></div>' +
      '<div class="sp-full-dots">' + dots + '</div>' +
    '</div>';
}

var TEMPLATE = _buildTemplate(0);

function mountSponsorFull(slotEl, props) {
  if (!slotEl) return;
  props = props || {};
  var slotKey = slotEl.id || ('sp-full-' + Math.random().toString(36).slice(2, 8));
  slotEl.setAttribute('data-sp-full-key', slotKey);

  slotEl.innerHTML = _buildTemplate(0);
  _renderSlide(slotEl, 0);

  var prevBtn = slotEl.querySelector('.sp-full-prev');
  if (prevBtn) {
    prevBtn.addEventListener('click', function () {
      var cur = parseInt(slotEl.getAttribute('data-sp-full-index') || '0', 10);
      _renderSlide(slotEl, cur - 1);
    });
  }

  var nextBtn = slotEl.querySelector('.sp-full-next');
  if (nextBtn) {
    nextBtn.addEventListener('click', function () {
      var cur = parseInt(slotEl.getAttribute('data-sp-full-index') || '0', 10);
      _renderSlide(slotEl, cur + 1);
    });
  }

  var dots = slotEl.querySelectorAll('.sp-full-dot');
  for (var i = 0; i < dots.length; i++) {
    dots[i].addEventListener('click', function () {
      var dotIdx = parseInt(this.getAttribute('data-sp-full-dot') || '0', 10);
      _renderSlide(slotEl, dotIdx);
    });
  }

  // Auto-rotation timer
  if (_fullTimers[slotKey]) clearInterval(_fullTimers[slotKey]);
  _fullTimers[slotKey] = setInterval(function () {
    if (!slotEl || !slotEl.isConnected) {
      clearInterval(_fullTimers[slotKey]);
      delete _fullTimers[slotKey];
      return;
    }
    var cur = parseInt(slotEl.getAttribute('data-sp-full-index') || '0', 10);
    _renderSlide(slotEl, cur + 1);
  }, 60000);
}

function unmountSponsorFull(slotEl) {
  if (!slotEl) return;
  var slotKey = slotEl.getAttribute('data-sp-full-key');
  if (slotKey && _fullTimers[slotKey]) {
    clearInterval(_fullTimers[slotKey]);
    delete _fullTimers[slotKey];
  }
  slotEl.innerHTML = '';
}

if (typeof window !== 'undefined') {
  window.SponsorFullTemplate = TEMPLATE;
  window.mountSponsorFull = mountSponsorFull;
  window.unmountSponsorFull = unmountSponsorFull;
  if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
    window.WidgetRegistry.register('SponsorFull', { mount: mountSponsorFull, unmount: unmountSponsorFull });
  }
}

export { TEMPLATE, mountSponsorFull, unmountSponsorFull };
