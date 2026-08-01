/**
 * InspirationWidget.mjs — dashboard Inspiration widget.
 * =====================================================
 * Visual featured inspiration card with:
 *   - Left visual tile (image or emoji in frosted glass)
 *   - Right content column (tag + title + description + CTA)
 *   - Two-column layout leveraging the grid-span-2 double width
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

  // ── Self-contained widget CSS ─────────────────────────────────────
  var INSP_CSS = ''
    + '.insp-widget{background:linear-gradient(135deg,rgba(167,139,250,0.1) 0%,rgba(6,182,212,0.06) 50%,rgba(16,185,129,0.05) 100%),rgba(15,23,42,0.4);border-color:rgba(167,139,250,0.3);display:flex;flex-direction:column}'
    + '.insp-widget .w-title{color:var(--palette-purple,#a78bfa)}'
    + '.insp-widget::before{display:none}'
    + '.insp-hero{flex:1;border-radius:12px;background:linear-gradient(135deg,rgba(167,139,250,0.18) 0%,rgba(6,182,212,0.10) 70%,transparent 100%),radial-gradient(ellipse at 80% 20%,rgba(255,255,255,0.06) 0%,transparent 60%),#0f172a;padding:16px;display:flex;flex-direction:row;align-items:stretch;gap:16px;min-height:124px;position:relative;overflow:hidden}'
    + '.insp-hero::before{content:\"\";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,0.04) 0px,rgba(255,255,255,0.04) 1px,transparent 1px,transparent 28px),repeating-linear-gradient(90deg,rgba(255,255,255,0.04) 0px,rgba(255,255,255,0.04) 1px,transparent 1px,transparent 28px)}'
    + '.insp-hero::after{content:\"\";position:absolute;inset:0;background:linear-gradient(180deg,rgba(15,23,42,0.15) 0%,rgba(15,23,42,0.05) 40%,rgba(15,23,42,0.3) 100%);pointer-events:none}'
    + '.insp-visual{width:160px;min-width:160px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:48px;background:linear-gradient(135deg,rgba(255,255,255,0.1),rgba(255,255,255,0.02));backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.05);background-size:cover;background-position:center;position:relative;overflow:hidden;z-index:1}'
    + '.insp-visual-image{display:block;width:100%;height:100%;object-fit:cover;border-radius:inherit;position:absolute;inset:0;z-index:0}'
    + '.insp-visual-fallback{position:relative;z-index:1;display:none}'
    + '.insp-visual-fallback.is-visible{display:block}'
    + '.insp-content{display:flex;flex-direction:column;justify-content:center;gap:6px;flex:1;min-width:0;position:relative;z-index:1}'
    + '.insp-tag{font-size:9.5px;color:var(--palette-purple,#a78bfa);text-transform:uppercase;letter-spacing:1.2px;font-weight:800;opacity:0.95}'
    + '.insp-title{font-family:Sora,sans-serif;font-weight:850;font-size:22px;line-height:1.1;margin:0;color:var(--text-primary,#f8fafc);letter-spacing:-0.3px}'
    + '.insp-sub{font-size:12px;color:var(--text-secondary,#94a3b8);margin:0;line-height:1.4;font-weight:500}'
    + '.insp-cta{margin-top:8px;display:inline-flex;align-items:center;justify-content:center;gap:6px;align-self:flex-start;min-height:36px;border-radius:8px;background:linear-gradient(135deg,rgba(167,139,250,0.3) 0%,rgba(6,182,212,0.22) 100%);border:1px solid rgba(167,139,250,0.3);color:var(--text-primary,#f8fafc);font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:0.6px;cursor:pointer;transition:all 0.2s ease;padding:0 16px}'
    + '.insp-cta:hover{border-color:var(--palette-purple,#a78bfa);background:linear-gradient(135deg,rgba(167,139,250,0.4) 0%,rgba(6,182,212,0.30) 100%);transform:translateY(-1px)}'
    + '.insp-mini-emoji{font-size:16px;line-height:1}'
    + '.insp-mini-title{flex:1;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}'
    + '.insp-mini-cta{color:var(--accent,#06b6d4);font-weight:800;margin-left:auto}'
    + '.insp-loading{flex:1;border-radius:12px;background:linear-gradient(135deg,rgba(167,139,250,0.10),rgba(6,182,212,0.06)),#0f172a;min-height:124px;padding:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--text-secondary,#94a3b8);position:relative;overflow:hidden}'
    + '.insp-loading::before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 20%,rgba(255,255,255,0.08) 45%,transparent 70%);transform:translateX(-100%);animation:inspLoadingSweep 1.8s ease-in-out infinite}'
    + '.insp-loading-label{font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase;position:relative;z-index:1}'
    + '.insp-loading-ring{width:24px;height:24px;border:2px solid rgba(167,139,250,0.25);border-top-color:var(--palette-purple,#a78bfa);border-radius:50%;animation:inspLoadingSpin 0.8s linear infinite;position:relative;z-index:1}'
    + '.insp-error{flex:1;min-height:124px;display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;color:var(--text-secondary,#94a3b8);font-size:11px;line-height:1.5}'
    + '@keyframes inspLoadingSweep{to{transform:translateX(100%)}}'
    + '@keyframes inspLoadingSpin{to{transform:rotate(360deg)}}'
    + '@media (prefers-reduced-motion:reduce){.insp-loading::before,.insp-loading-ring{animation:none}}';

  // ── Unsplash fallback pool — used when inspiration data has no photo ──
  // Sourced from fixtures/unsplash-assets.json5 adventures + inspiration pools.
  var UNSPLASH_FALLBACK = [
    // Adventure (8)
    'https://images.unsplash.com/photo-1505765050516-f72dcac9c60e?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1465447142348-e9952c393450?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1500964757637-c85e8a162699?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1500534623283-312aade485b7?auto=format&fit=crop&w=800&q=80',
    // Celestial — moon / star gazing / night sky (5)
    'https://images.unsplash.com/photo-1536240478700-b869070f9279?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1507400492013-162706c8c05e?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1532767153582-b1a0e6145009?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1495616811223-4d98c6e9c869?auto=format&fit=crop&w=800&q=80',
    // Seasons — spring / summer / autumn / winter (4)
    'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1507371341162-763b5e819408?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1483921020237-2ff51e8e4b22?auto=format&fit=crop&w=800&q=80',
  ];

  function _pickUnsplash() {
    return UNSPLASH_FALLBACK[Math.floor(Math.random() * UNSPLASH_FALLBACK.length)];
  }

  function _isRenderableImage(value) {
    if (typeof value !== 'string') return false;
    var trimmed = value.trim();
    return trimmed !== '' && trimmed !== 'null' && trimmed !== 'undefined';
  }

  function _escapeImageAttr(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function _buildVisualHtml(imageUrl, emoji) {
    var hasImage = _isRenderableImage(imageUrl);
    var safeUrl = _escapeImageAttr(imageUrl);
    var safeEmoji = _escapeImageAttr(emoji || '✨');
    return '<div class="insp-visual">'
      + (hasImage ? '<img class="insp-visual-image" src="' + safeUrl + '" alt="" loading="lazy">' : '')
      + '<span class="insp-visual-fallback' + (hasImage ? '' : ' is-visible') + '" aria-hidden="true">' + safeEmoji + '</span>'
      + '</div>';
  }

  function _wireVisualFallback(root) {
    if (!root || typeof root.querySelector !== 'function') return;
    var visual = root.querySelector('.insp-visual');
    if (!visual) return;
    var image = visual.querySelector('.insp-visual-image');
    var fallback = visual.querySelector('.insp-visual-fallback');
    if (!image || typeof image.addEventListener !== 'function') return;
    image.addEventListener('error', function () {
      if (image.parentNode) image.parentNode.removeChild(image);
      if (fallback && fallback.classList && typeof fallback.classList.add === 'function') {
        fallback.classList.add('is-visible');
      }
    }, { once: true });
  }

  var CURATED = [
    { name: 'The Maple Pass Loop', region: 'North Cascades', desc: 'A 12km ridge traverse through golden larches and granite basins — peak color hits the second week of October.', emoji: '🍂' },
    { name: 'Half Dome Summit', region: 'Yosemite', desc: 'The iconic cable route to the summit. 14km round trip with 1,500m of elevation gain through giant sequoias.', emoji: '🏔️' },
    { name: 'Tre Cime di Lavaredo', region: 'Dolomites', desc: 'Three jagged spires in the heart of the Italian Alps. The loop circumnavigation is 12km of exposed grandeur.', emoji: '🏔️' },
    { name: 'Angel\'s Landing', region: 'Zion', desc: 'A heart-pounding 8km out-and-back with 600m of ascent and exposed chain-assisted sections overlooking Zion Canyon.', emoji: '🌵' },
    { name: 'Cinque Terre Coastal Walk', region: 'Liguria', desc: 'Five pastel villages linked by cliffside trails. The full 12km coastal path offers azure water and terraced vineyards.', emoji: '🌊' },
    { name: 'Mount Fuji Yoshida Trail', region: 'Japan', desc: 'The classic 8km ascent to Japan\'s highest peak. Best during the summer climbing season when trails are open.', emoji: '🗻' },
    { name: 'Patagonia W Trek', region: 'Torres del Paine', desc: 'A 5-day 80km circuit through granite spires, glacial lakes, and wind-swept steppe in Chilean Patagonia.', emoji: '🌬️' },
    { name: 'Dolomites Alta Via 1', region: 'Italian Alps', desc: 'A 10-day high-level route across the pale Dolomite mountains. Via ferrata sections reward with vertigo-inducing views.', emoji: '🏔️' },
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
    var details = place.details || place.excerpt || place.description || place.desc || '';
    var imgUrl = place.img || place.image || place.imageUrl || '';
    var emoji = place.emoji || INSPIRATION_EMOJIS[Math.floor(Math.random() * INSPIRATION_EMOJIS.length)];
    var tags = place.tags || [];
    var tag = tags.length > 0 ? tags.slice(0, 2).join(' · ') : (region || 'Saved location');
    tag = '✨ ' + tag;
    var sub = details || (region ? 'Explore ' + name + ' in ' + region + '.' : 'Discover ' + name + '.');
    var ctaHref = place.ctaHref || place.wiki || place.link || place.url || '#';
    return { tag: tag, title: name, sub: sub, location: region || name, ctaHref: ctaHref, image: imgUrl, emoji: emoji };
  }

  function getSavedRoutes() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        // Respect the Saved Routes idea source toggle (insp_savedRoutes).
        // Defaults to ON when unset — mirrors the other insp_<key> flags.
        if (window.localStorage.getItem('insp_savedRoutes') === 'false') return [];
        var raw = window.localStorage.getItem('td_saved_routes');
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr) && arr.length > 0) return arr;
        }
      }
    } catch (_) {}
    return [];
  }

  function formatRoute(route) {
    if (!route) return null;
    var name = route.name || 'Untitled Route';
    var activity = route.activity || 'hiking';
    var emoji = (activity === 'hiking' ? '⛰️' : activity === 'cycling' ? '🚴' : activity === 'running' ? '🏃' : activity === 'walking' ? '🚶' : '📍');
    var dist = route.distance ? route.distance.toFixed(1) + ' km' : '';
    var dur = route.duration ? (route.duration >= 60 ? Math.round(route.duration / 60) + 'h' : route.duration + 'm') : '';
    var parts = [dist, dur].filter(Boolean);
    var details = parts.join(' · ') || activity.charAt(0).toUpperCase() + activity.slice(1);
    var tag = '📂 Saved Route';
    var sub = 'Revisit your saved route: ' + name + '. ' + (details ? details + '.' : '');
    return { tag: tag, title: name, sub: sub, location: '', ctaHref: '#', image: '', emoji: emoji };
  }

  function getFeatured() {
    var places = getPlaces();
    if (places.length > 0) {
      var pick = pickFeatured(places);
      if (pick) return formatPlace(pick);
    }
    var routes = getSavedRoutes();
    if (routes.length > 0) {
      var rPick = pickFeatured(routes);
      if (rPick) return formatRoute(rPick);
    }
    return null;
  }

  function _buildDraft(choice) {
    var draft = {};
    var place = choice.place || {};

    // Destination / origin from inspiration data
    if (place.name) draft.destination = place.name;
    else if (choice.name) draft.destination = choice.name;
    else if (choice.title) draft.destination = choice.title;

    if (place.locationName) draft.origin = place.locationName;

    // Coords: from choice.place.coords or choice.coords
    var coords = place.coords || choice.coords;
    if (coords) {
      if (coords.lat != null) draft.originLat = coords.lat;
      if (coords.lon != null) draft.originLon = coords.lon;
      else if (coords.lng != null) draft.originLon = coords.lng;
    }

    // Activity type
    if (choice.activity) {
      var act = String(choice.activity);
      // Strip emoji prefix (keep text only)
      var emojiMatch = act.match(/^([\uD800-\uDBFF][\uDC00-\uDFFF]\s*)?(.+?)(\s*[\uD800-\uDBFF][\uDC00-\uDFFF])?$/);
      if (emojiMatch && emojiMatch[2]) act = emojiMatch[2].trim();
      var actLower = act.toLowerCase();
      if (actLower.indexOf('hike') !== -1 || actLower.indexOf('hiking') !== -1) draft.activity = 'Hiking';
      else if (actLower.indexOf('walk') !== -1) draft.activity = 'Walking';
      else if (actLower.indexOf('cycle') !== -1 || actLower.indexOf('bike') !== -1) draft.activity = 'Cycling';
      else if (actLower.indexOf('run') !== -1) draft.activity = 'Running';
      else draft.activity = act.charAt(0).toUpperCase() + act.slice(1).toLowerCase();
    }

    // Distance: parse from choice text for "XXkm" patterns
    var distMatch = (choice.text || '').match(/(\d+)\s*(?:km|kilometre|kilometer|kilómetro)/i);
    if (distMatch) draft.estimatedDistance = parseInt(distMatch[1], 10);

    // Duration: estimate from activity + distance
    if (draft.activity && draft.estimatedDistance) {
      var speedMap = { 'Hiking': 4, 'Walking': 5, 'Running': 10, 'Cycling': 15 };
      var speed = speedMap[draft.activity] || 5;
      var hrs = draft.estimatedDistance / speed;
      draft.durationDays = Math.max(0.5, Math.round(hrs / 8 * 10) / 10); // round to 0.5 increments
    }

    // Image from generator or place
    var imgUrl = choice.img || place.img || place.imageUrl || '';
    if (imgUrl) draft.inspirationImage = imgUrl;

    // Trip name
    if (place.name) draft.tripName = place.name;

    // Intensity: default to moderate
    draft.intensity = 'mod';

    // Tag from inspiration badge
    if (choice.badge) draft.inspirationTag = choice.badge;

    return draft;
  }

  function _navigateToDesigner() {
    try {
      if (typeof window !== 'undefined' && window.globalShellMode &&
          typeof window.globalShellMode.set === 'function') {
        window.globalShellMode.set('designing');
      }
    } catch (_) {}
  }

  function _bindCta(slotEl, data) {
    var ctaBtn = slotEl.querySelector('#insp-widget-cta');
    if (ctaBtn && typeof ctaBtn.addEventListener === 'function' && !ctaBtn.dataset.inspWired) {
      ctaBtn.dataset.inspWired = 'true';
      ctaBtn.addEventListener('click', function () {
        try {
          var draft = _buildDraft(data);
          if (typeof window !== 'undefined' && window.localStorage && Object.keys(draft).length > 0) {
            window.localStorage.setItem('td_shell_designer_draft', JSON.stringify(draft));
          }
          _navigateToDesigner();
        } catch (_) {}
      });
    }
  }

  function _buildLoadingMarkup() {
    return '<style>' + INSP_CSS + '</style>' +
      window.BaseWidget.container(
        window.BaseWidget.header('✨', 'Inspiration', null, { titleId: 'insp-widget-title', i18nKey: 'widget.title.inspiration' }) +
        '<div class="widget-mini-preview" aria-hidden="true">' +
          '<span class="insp-mini-emoji">✨</span>' +
          '<span class="insp-mini-title">Loading inspiration…</span>' +
        '</div>' +
        '<div class="insp-loading" id="insp-hero-root" role="status" aria-live="polite" aria-label="Loading inspiration">' +
          '<span class="insp-loading-ring" aria-hidden="true"></span>' +
          '<span class="insp-loading-label">Preparing your next idea…</span>' +
        '</div>',
        'featured insp-widget insp-widget--loading',
        { labelledBy: 'insp-widget-title' }
      );
  }

  function _buildErrorMarkup() {
    return '<style>' + INSP_CSS + '</style>' +
      window.BaseWidget.container(
        window.BaseWidget.header('✨', 'Inspiration', null, { titleId: 'insp-widget-title', i18nKey: 'widget.title.inspiration' }) +
        '<div class="insp-error" role="status" aria-live="polite">Could not load inspiration right now.<br>Please try refreshing.</div>',
        'empty insp-widget',
        { labelledBy: 'insp-widget-title' }
      );
  }

  function _renderChoice(slotEl, choice) {
    if (!slotEl || !choice) return;
    var hero = slotEl.querySelector('#insp-hero-root');
    if (!hero) return;

    var tag = choice.badge || '✨ Inspiration';
    var rawText = choice.text || '';
    // Inject inline styles for highlights so they render visually parsed
    rawText = rawText.replace(/class="insp-highlight-val"/g, 'class="insp-highlight-val" style="color:var(--accent,#06b6d4);font-weight:800;"');
    rawText = rawText.replace(/class="insp-highlight-loc"/g, 'class="insp-highlight-loc" style="color:var(--palette-purple,#a78bfa);font-weight:800;"');

    // Hide redundant "FROM X TO X" lines for local trips
    var fromToHtml = '';
    if (choice.fromTo) {
      var match = choice.fromTo.match(/^FROM\s+(.+)\s+TO\s+(.+)$/i);
      if (!(match && match[1].trim().toLowerCase() === match[2].trim().toLowerCase())) {
        fromToHtml = '<div class="inspiration-travel-pill" style="font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:6px;font-weight:600;">' + choice.fromTo + '</div>';
      }
    }

    // Priority: generator's choice.img → place.img → place.imageUrl → Unsplash fallback
    var imgUrl = _isRenderableImage(choice.img) ? choice.img : (choice.place && _isRenderableImage(choice.place.img) ? choice.place.img : (choice.place && _isRenderableImage(choice.place.imageUrl) ? choice.place.imageUrl : ''));

    // Fallback to a random Unsplash adventure photo when no image from data
    var bgUrl = _isRenderableImage(imgUrl) ? imgUrl : _pickUnsplash();
    var visualHtml = _buildVisualHtml(bgUrl, choice.emoji || (choice.place && choice.place.emoji) || '✨');

    // Extract data for accent chips
    var locName = choice.place ? (choice.place.name || '') : '';
    var distMatch = rawText.match(/<span[^>]*class="insp-highlight-val"[^>]*>([^<]+)<\/span>/);
    var distVal = distMatch ? distMatch[1] : '';

    // ── Accent chips row ──
    var chipsHtml = '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;margin-top:8px;">';
    var chipStyle = 'display:inline-flex;align-items:center;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.1);padding:4px 10px;border-radius:99px;font-size:10px;color:var(--text-secondary,#94a3b8);gap:4px;font-weight:600;';
    if (locName) {
      chipsHtml += '<span style="' + chipStyle + '">📍 ' + locName + '</span>';
    }
    if (distVal) {
      chipsHtml += '<span style="' + chipStyle + '">📏 ' + distVal + '</span>';
    } else if (choice.travelLabel && choice.travelLabel.indexOf('Local') === -1) {
      var strippedLabel = choice.travelLabel.replace(/<[^>]+>/g, '').replace(/^[📍🔭📏\s]+/, '').trim();
      if (strippedLabel) {
        chipsHtml += '<span style="' + chipStyle + '">🔭 ' + strippedLabel + '</span>';
      }
    }
    if (choice.activity) {
      var cleanAct = choice.activity;
      // Strip leading or trailing emoji (surrogate pairs) but keep text
      var emojiMatch = cleanAct.match(/^([\uD800-\uDBFF][\uDC00-\uDFFF]\s*)?(.+?)(\s*[\uD800-\uDBFF][\uDC00-\uDFFF])?$/);
      if (emojiMatch && emojiMatch[2]) cleanAct = emojiMatch[2].trim();
      chipsHtml += '<span style="' + chipStyle + '">🏃 ' + (cleanAct || 'Activity') + '</span>';
    }
    if (choice.time && String(choice.time) !== '0' && String(choice.time) !== '') {
      var t = String(choice.time);
      var suffix = (t.indexOf('day') === -1 && t.indexOf('hr') === -1 && t.indexOf('min') === -1) ? ' days' : '';
      chipsHtml += '<span style="' + chipStyle + '">⏱️ ' + t + suffix + '</span>';
    }
    chipsHtml += '</div>';

    hero.innerHTML =
      visualHtml +
      '<div class="insp-content" style="justify-content:flex-start;">' +
        '<span class="insp-tag" style="display:inline-block;font-size:9px;font-weight:800;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);padding:3px 10px;border-radius:999px;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.5px;width:fit-content;">' + tag + '</span>' +
        '<div class="insp-title-html" style="font-family:\'Outfit\',sans-serif;font-size:14px;font-weight:500;color:var(--text-primary,#f8fafc);line-height:1.4;margin-bottom:4px;">' + rawText + '</div>' +
        fromToHtml +
        chipsHtml +
        '<button type="button" class="insp-cta" id="insp-widget-cta" aria-label="View trip inspiration details">' +
          (choice.travelLabel && choice.travelLabel.indexOf('Local') !== -1 ? 'Explore Nearby' : 'Plan This Trip') + ' <span style="font-size:9px;">→</span>' +
        '</button>' +
      '</div>';

    _wireVisualFallback(slotEl);
    _bindCta(slotEl, choice);

    // Keep the collapsed mini-preview in sync with the generated choice
    var miniEmojiEl = slotEl.querySelector('[data-bind="insp-mini-emoji"]');
    if (miniEmojiEl) miniEmojiEl.textContent = choice.emoji || (choice.place && choice.place.emoji) || '✨';
    var miniTitleEl = slotEl.querySelector('[data-bind="insp-mini-title"]');
    if (miniTitleEl) {
      var cleanTitle = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      miniTitleEl.textContent = (cleanTitle ? cleanTitle.slice(0, 56) : 'Inspiration') + (cleanTitle.length > 56 ? '…' : '');
    }
  }

  function mountInspirationWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    // Each mount owns one request generation. A late callback from an older
    // mount/refresh must never repaint this slot with stale or random content.
    var requestId = (slotEl.__inspRequestId || 0) + 1;
    slotEl.__inspRequestId = requestId;
    if (slotEl.__inspLoadTimeout) {
      clearTimeout(slotEl.__inspLoadTimeout);
      slotEl.__inspLoadTimeout = null;
    }

    var canGenerate = window.API && typeof window.API.rpc === 'function' &&
      typeof window.globalGenerateInspiration === 'function';

    // Do not paint getFeatured() here: it is a synchronous preview and was
    // the source of the visible random-idea flash before the canonical
    // generator finished. The loading shell remains stable until onChoice.
    if (canGenerate) {
      slotEl.innerHTML = _buildLoadingMarkup();
      slotEl.__inspLoadTimeout = setTimeout(function () {
        if (slotEl.__inspRequestId !== requestId) return;
        slotEl.__inspRequestId += 1;
        slotEl.__inspLoadTimeout = null;
        slotEl.innerHTML = _buildErrorMarkup();
      }, 15000);

      window.globalGenerateInspiration(!!props.hasLastAdventure, true, null, function (choice) {
        if (slotEl.__inspRequestId !== requestId || !choice) return;
        if (slotEl.__inspLoadTimeout) {
          clearTimeout(slotEl.__inspLoadTimeout);
          slotEl.__inspLoadTimeout = null;
        }
        _renderChoice(slotEl, choice);
      });
      return;
    }

    // Without the canonical generator, never invent a synchronous preview.
    // Explicit data is safe to render; otherwise keep the same deterministic
    // error state rather than calling getFeatured() / _pickUnsplash().
    var data = props.data;
    if (!data) {
      slotEl.innerHTML = _buildErrorMarkup();
      return;
    }

    // Explicit fallback data may render without a photo, but it must not
    // introduce a new random image while the canonical source is unavailable.
    var bgUrl = _isRenderableImage(data.image) ? data.image : '';
    var visualHtml = _buildVisualHtml(bgUrl, data.emoji || '✨');

    var html =
      '<style>' + INSP_CSS + '</style>' +
      window.BaseWidget.container(
        window.BaseWidget.header('✨', 'Inspiration', null, { titleId: 'insp-widget-title', i18nKey: 'widget.title.inspiration' }) +
        '<div class="widget-mini-preview">' +
          '<span class="insp-mini-emoji" data-bind="insp-mini-emoji" aria-hidden="true">' + (data.emoji || '✨') + '</span>' +
          '<span class="insp-mini-title" data-bind="insp-mini-title">' + data.title + '</span>' +
          '<span class="insp-mini-cta" aria-hidden="true">→</span>' +
        '</div>' +
        '<div class="insp-hero" id="insp-hero-root">' +
          visualHtml +
          '<div class="insp-content">' +
            '<span class="insp-tag" data-bind="insp-tag" style="display:inline-block;font-size:9px;font-weight:800;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.12);border:1px solid rgba(6,182,212,0.25);padding:2px 8px;border-radius:999px;margin-bottom:4px;text-transform:uppercase;letter-spacing:0.5px;width:fit-content;">' + data.tag + '</span>' +
            '<h2 class="insp-title" data-bind="insp-title" style="font-family:\'Outfit\',sans-serif;font-size:20px;font-weight:800;color:var(--text-primary,#f8fafc);line-height:1.2;margin-bottom:4px;">' + data.title + '</h2>' +
            '<p class="insp-sub" data-bind="insp-sub" style="font-size:11px;color:var(--text-secondary,#94a3b8);line-height:1.5;margin-bottom:10px;">' + data.sub + '</p>' +
            '<button type="button" class="insp-cta" id="insp-widget-cta" aria-label="View trip inspiration details">' +
              'Plan This Trip <span style=\"font-size:9.5px;\">→</span>' +
            '</button>' +
          '</div>' +
        '</div>',
        'featured insp-widget',
        { labelledBy: 'insp-widget-title' }
      );

    slotEl.innerHTML = html;

    // Keep the collapsed mini-preview in sync with the featured data
    var miniEmojiEl = slotEl.querySelector('[data-bind="insp-mini-emoji"]');
    if (miniEmojiEl) miniEmojiEl.textContent = data.emoji || '✨';
    var miniTitleEl = slotEl.querySelector('[data-bind="insp-mini-title"]');
    if (miniTitleEl) miniTitleEl.textContent = data.title;

    _wireVisualFallback(slotEl);
    _bindCta(slotEl, data);

  }

  function unmountInspirationWidget(slotEl) {
    if (!slotEl) return;
    // Invalidate any in-flight generator callback before clearing the DOM.
    slotEl.__inspRequestId = (slotEl.__inspRequestId || 0) + 1;
    if (slotEl.__inspLoadTimeout) {
      clearTimeout(slotEl.__inspLoadTimeout);
      slotEl.__inspLoadTimeout = null;
    }
    slotEl.innerHTML = '';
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
