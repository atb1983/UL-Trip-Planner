/**
 * InspirationWidget.mjs — dashboard Inspiration widget.
 * =====================================================
 * Visual featured inspiration card with:
 *   - Hero gradient background
 *   - Tag + title + description
 *   - CTA button
 *   - Refresh + settings actions
 *
 * Mount contract:
 *   window.mountInspirationWidget(slotEl, props)
 *   window.unmountInspirationWidget(slotEl)
 *   window.refreshInspirationWidget(slotEl, data)
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 */

(function () {
  'use strict';

  var CURATED = [
    { name: 'The Maple Pass Loop', region: 'North Cascades', desc: 'A 12km ridge traverse through golden larches and granite basins — peak color hits the second week of October.', emoji: '🍂', img: '' },
    { name: 'Half Dome Summit', region: 'Yosemite', desc: 'The iconic cable route to the summit. 14km round trip with 1,500m of elevation gain through giant sequoias.', emoji: '🏔️', img: '' },
    { name: 'Tre Cime di Lavaredo', region: 'Dolomites', desc: 'Three jagged spires in the heart of the Italian Alps. The loop circumnavigation is 12km of exposed grandeur.', emoji: '🏔️', img: '' },
    { name: 'Angel\'s Landing', region: 'Zion', desc: 'A heart-pounding 8km out-and-back with 600m of ascent and exposed chain-assisted sections overlooking Zion Canyon.', emoji: '🌵', img: '' },
    { name: 'Cinque Terre Coastal Walk', region: 'Liguria', desc: 'Five pastel villages linked by cliffside trails. The full 12km coastal path offers azure water and terraced vineyards.', emoji: '🌊', img: '' },
    { name: 'Mount Fuji Yoshida Trail', region: 'Japan', desc: 'The classic 8km ascent to Japan\'s highest peak. Best during the summer climbing season when trails are open.', emoji: '🗻', img: '' },
    { name: 'Patagonia W Trek', region: 'Torres del Paine', desc: 'A 5-day 80km circuit through granite spires, glacial lakes, and wind-swept steppe in Chilean Patagonia.', emoji: '🌬️', img: '' },
    { name: 'Dolomites Alta Via 1', region: 'Italian Alps', desc: 'A 10-day high-level route across the pale Dolomite mountains. Via ferrata sections reward with vertigo-inducing views.', emoji: '🏔️', img: '' },
  ];

  var INSPIRATION_EMOJIS = ['🏔️', '🌲', '⛰️', '🏕️', '🗻', '🌋', '🏝️', '🌄', '🌅', '🏞️'];

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      var stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      var lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    var dict = window.i18nDict;
    var out = rootHtml;
    out = out.replace(
      /<([a-zA-Z][a-zA-Z0-9]*)([^>]*?)data-i18n="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        var value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function getPlaces() {
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getFavourites === 'function') {
        var favs = window.appDataStore.getFavourites();
        if (Array.isArray(favs) && favs.length > 0) {
          var valid = [];
          for (var fi = 0; fi < favs.length; fi++) {
            if (favs[fi] && (favs[fi].name || favs[fi].title || favs[fi].locationName)) {
              valid.push(favs[fi]);
            }
          }
          if (valid.length > 0) return valid;
        }
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_favourite_places');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw2 = window.localStorage.getItem('td_saved_places');
        if (raw2) {
          var parsed2 = JSON.parse(raw2);
          if (Array.isArray(parsed2) && parsed2.length > 0) return parsed2;
        }
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw3 = window.localStorage.getItem('td_locations');
        if (raw3) {
          var parsed3 = JSON.parse(raw3);
          if (Array.isArray(parsed3) && parsed3.length > 0) return parsed3;
        }
      }
    } catch (_) {}
    return [];
  }

  function pickFeatured(places) {
    if (!places || places.length === 0) return null;
    var daySeed = 0;
    try {
      var now = new Date();
      daySeed = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
      daySeed = daySeed ^ (places.length * 137);
    } catch (_) {
      daySeed = Math.floor(Math.random() * 99999);
    }
    return places[daySeed % places.length];
  }

  function formatPlace(place) {
    if (!place) return null;
    var name = place.name || place.title || place.locationName || 'Unknown destination';
    var region = place.region || place.country || '';
    var details = place.details || place.excerpt || place.description || '';
    var imgUrl = place.img || place.image || place.imageUrl || '';
    var tags = place.tags || [];
    var tag = tags.length > 0 ? tags.slice(0, 2).join(' · ') : (region || 'Saved location');
    tag = '✨ ' + tag;
    var sub = details || (region ? 'Explore ' + name + ' in ' + region + '.' : 'Discover ' + name + '.');
    var ctaHref = place.ctaHref || place.wiki || place.link || place.url || '#';
    return { tag: tag, title: name, sub: sub, location: region || name, ctaHref: ctaHref, image: imgUrl };
  }

  function getFeatured() {
    var places = getPlaces();
    if (places.length > 0) {
      var pick = pickFeatured(places);
      if (pick) return formatPlace(pick);
    }
    return null;
  }

  function _buildHeroStyle(data) {
    var heroStyle = 'background:linear-gradient(135deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0.55) 100%), radial-gradient(circle at 30% 30%, rgba(167,139,250,0.25) 0%, transparent 60%), radial-gradient(circle at 80% 70%, rgba(6,182,212,0.25) 0%, transparent 60%);';
    if (data.image) {
      heroStyle = 'background-image:url("' + data.image.replace(/"/g, '%22') + '"), linear-gradient(135deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0.55) 100%), radial-gradient(circle at 30% 30%, rgba(167,139,250,0.25) 0%, transparent 60%), radial-gradient(circle at 80% 70%, rgba(6,182,212,0.25) 0%, transparent 60%);background-size:cover, auto, auto, auto;background-position:center, 0 0, 0 0, 0 0;';
    }
    return heroStyle;
  }

  function _bindCta(slotEl, data) {
    var ctaBtn = slotEl.querySelector('#insp-widget-cta');
    if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
      ctaBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('favourites');
          } else if (data.ctaHref && data.ctaHref !== '#') {
            window.location.hash = data.ctaHref.replace(/^#?\/?/, '');
          }
        } catch (_) {}
      });
    }
  }

  function _bindRefresh(slotEl) {
    var refreshBtn = slotEl.querySelector('#insp-refresh-btn');
    if (refreshBtn && typeof refreshBtn.addEventListener === 'function') {
      refreshBtn.addEventListener('click', function () {
        try {
          refreshBtn.setAttribute('aria-busy', 'true');
          setTimeout(function () { refreshBtn.removeAttribute('aria-busy'); }, 2500);
          if (typeof window.globalGenerateInspiration === 'function') {
            window.globalGenerateInspiration(true, false, null, function (choice) {
              _renderChoice(slotEl, choice);
            });
          } else if (typeof window.globalGenerateInspiration === 'function') {
            window.globalGenerateInspiration(true);
          }
        } catch (_) {}
      });
    }
  }

  function _bindSettings(slotEl) {
    var settingsBtn = slotEl.querySelector('#insp-settings-btn');
    if (settingsBtn && typeof settingsBtn.addEventListener === 'function') {
      settingsBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalOpenPreferencesModal === 'function') {
            window.globalOpenPreferencesModal('inspiration');
          }
        } catch (_) {}
      });
    }
  }

  function _renderChoice(slotEl, choice) {
    if (!slotEl || !choice) return;
    var hero = slotEl.querySelector('#insp-hero-root');
    if (!hero) return;

    var tag = choice.badge || '✨ Inspiration';
    var title = choice.place ? (choice.place.name || 'Explore') : 'Explore';
    var sub = choice.text || '';
    sub = sub.replace(/<[^>]+>/g, '');
    if (sub.length > 140) sub = sub.substring(0, 137) + '...';
    var fromTo = choice.fromTo || '';
    var travel = choice.travelLabel || '';

    hero.innerHTML =
      '<div class="insp-content" style="position:relative;z-index:1;padding:14px 16px;">' +
        '<span class="insp-tag" style="display:inline-block;font-size:9px;font-weight:800;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);padding:2px 8px;border-radius:999px;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">' + tag + '</span>' +
        '<h2 class="insp-title" style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.2;margin-bottom:4px;">' + title + '</h2>' +
        '<p class="insp-sub" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin-bottom:10px;">' + sub + '</p>' +
        (fromTo ? '<div class="inspiration-travel-pill" style="margin-bottom:6px;">' + fromTo + '</div>' : '') +
        (travel ? '<div style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:8px;">' + travel + '</div>' : '') +
        '<button type="button" class="insp-cta" id="insp-widget-cta" aria-label="View trip inspiration details" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,#06b6d4,#0891b2);border:none;color:#fff;font-size:10.5px;font-weight:800;cursor:pointer;font-family:inherit;transition:all 0.15s ease;box-shadow:0 2px 8px rgba(6,182,212,0.25);">' +
          'Plan This Trip <span style="font-size:9px;">→</span>' +
        '</button>' +
      '</div>';

    _bindCta(slotEl, choice);
  }

  function mountInspirationWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;
    var locale = props.locale || detectLocale();
    var data = props.data || getFeatured();
    if (!data) {
      data = { tag: '✨ Daily inspiration', title: 'Explore Favourites', sub: 'Save places to see personalized trip inspiration here.', image: '' };
    }

    var heroStyle = _buildHeroStyle(data);

    var html =
      '<div class="widget featured insp-widget" role="region" aria-labelledby="insp-widget-title" style="overflow:hidden;">' +
        '<div class="w-h">' +
          '<span class="w-emoji" aria-hidden="true">✨</span>' +
          '<span class="w-title" id="insp-widget-title">Inspiration</span>' +
          '<span class="widget-actions">' +
            '<button type="button" class="widget-action-btn insp-refresh-btn" id="insp-refresh-btn" title="Refresh inspiration" aria-label="Refresh inspiration">🔄</button>' +
            '<button type="button" class="widget-action-btn insp-settings-btn" id="insp-settings-btn" title="Inspiration settings" aria-label="Inspiration settings">⚙️</button>' +
          '</span>' +
        '</div>' +
        '<div class="insp-hero" id="insp-hero-root" style="' + heroStyle + 'position:relative;overflow:hidden;border-radius:10px;margin:0 2px 8px;min-height:120px;">' +
          '<div class="insp-content" style="position:relative;z-index:1;padding:14px 16px;">' +
            '<span class="insp-tag" data-bind="insp-tag" style="display:inline-block;font-size:9px;font-weight:800;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);padding:2px 8px;border-radius:999px;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;">' + data.tag + '</span>' +
            '<h2 class="insp-title" data-bind="insp-title" style="font-family:\'Outfit\',sans-serif;font-size:18px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.2;margin-bottom:4px;">' + data.title + '</h2>' +
            '<p class="insp-sub" data-bind="insp-sub" style="font-size:10.5px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin-bottom:10px;">' + data.sub + '</p>' +
            '<button type="button" class="insp-cta" id="insp-widget-cta" aria-label="View trip inspiration details" style="display:inline-flex;align-items:center;gap:6px;padding:6px 14px;border-radius:var(--radius-sm,8px);background:linear-gradient(135deg,#06b6d4,#0891b2);border:none;color:#fff;font-size:10.5px;font-weight:800;cursor:pointer;font-family:inherit;transition:all 0.15s ease;box-shadow:0 2px 8px rgba(6,182,212,0.25);">' +
              'Plan This Trip <span style="font-size:9px;">→</span>' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    slotEl.innerHTML = html;

    var setText = function (sel, val) {
      var el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val || '');
    };

    _bindCta(slotEl, data);
    _bindRefresh(slotEl);
    _bindSettings(slotEl);

    if (typeof window.globalGenerateInspiration === 'function') {
      window.globalGenerateInspiration(!!props.hasLastAdventure, true, null, function (choice) {
        _renderChoice(slotEl, choice);
      });
    }
  }

  function unmountInspirationWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshInspirationWidget(slotEl, data) {
    if (!slotEl) return;
    var props = {};
    if (data) props.data = data;
    mountInspirationWidget(slotEl, props);
  }

  if (typeof window !== 'undefined') {
    window.mountInspirationWidget = mountInspirationWidget;
    window.unmountInspirationWidget = unmountInspirationWidget;
    window.refreshInspirationWidget = refreshInspirationWidget;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('Inspiration', {
        mount: mountInspirationWidget,
        unmount: unmountInspirationWidget
      });
    }
  }
})();
