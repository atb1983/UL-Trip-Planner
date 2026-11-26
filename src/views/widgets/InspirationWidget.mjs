/**
 * InspirationWidget.mjs — dashboard Inspiration widget.
 * =====================================================
 * Visual featured inspiration card with:
 *   - Left visual tile (image or emoji in frosted glass)
 *   - Content column (tag + title + description + chips + CTA)
 *   - Single-column layout
 *
 * Mount contract:
 *   window.mountInspirationWidget(slotEl, props)
 *   window.unmountInspirationWidget(slotEl)
 *   window.refreshInspirationWidget(slotEl, data)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // ── Self-contained widget CSS ─────────────────────────────────────
  var INSP_CSS = ''
    // Card chrome — NORMALIZED (user request): the widget card rides the
    // shared .widget / --widget-card-bg contract like every other widget
    // (base 160deg gradient + the slot's data-widget-tint wash). The old
    // bespoke 0.4-alpha base was far more transparent than every other card
    // (0.72/0.82) and washed out over a light canvas. The purple border +
    // flex column stay as Inspiration identity.
    + '.insp-widget{border-color:rgba(167,139,250,0.3);display:flex;flex-direction:column}'
    + '.insp-widget .w-title{color:var(--palette-purple,#a78bfa)}'
    + '.insp-widget::before{display:none}'
    + '.insp-hero{flex:1;border-radius:var(--radius,#12px);background-color:var(--glass-strong,#0f172a);padding:18px;display:flex;flex-direction:column;align-items:stretch;gap:6px;min-height:200px;position:relative;overflow:hidden;background-size:cover;background-position:center;transition:transform 0.3s cubic-bezier(0.25,0.8,0.25,1),box-shadow 0.3s ease;cursor:pointer}'
    // Glass overlay: stronger scrim + frosted backdrop so text and buttons
    // stay readable over bright photos (TODO: inspiration bg needs glass overlay).
    + '.insp-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(3,7,18,0.38) 0%,rgba(3,7,18,0.58) 38%,rgba(3,7,18,0.92) 100%);pointer-events:none;z-index:0}'
    + '.insp-hero:hover{transform:translateY(-2px);box-shadow:0 12px 36px rgba(0,0,0,0.45)}'
     // Single-column layout: content stacks vertically in one column.
     + '.insp-content{display:grid;grid-template-columns:1fr;gap:8px;flex:1;min-width:0;position:relative;z-index:1;margin-top:auto;align-items:start}'
     + '.insp-tag{grid-column:1;justify-self:start}'
     + '.insp-title-html{grid-column:1}'
     + '.inspiration-travel-pill{grid-column:1;margin:0}'
     // Fallback-data path uses .insp-title/.insp-sub instead of .insp-title-html
     + '.insp-title{grid-column:1;margin:0}'
     + '.insp-sub{grid-column:1;margin:0}'
     + '.insp-chips{grid-column:1;margin-top:4px;margin-bottom:2px}'
     // CTA row — right-aligned (user request): the Start trip button
    // sits flush right under the chips instead of hugging the left edge.
    // `width:100%` is load-bearing: `.insp-widget .insp-content` (global
    // stylesheet) is a column flex box whose cross-axis alignment comes from
    // this block's `align-items:start`, so without it the row shrinks to its
    // content, sits at the left edge and `justify-content:flex-end` has no
    // free space to distribute.
    + '.insp-cta-row{grid-column:1;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;width:100%}'
    // Night-sky treatment for moon-themed ideas (full/new/quarter moon): a deep
    // indigo overlay + violet-tinted tag so the card reads as a stargazing moment.
    + '.insp-hero.insp-hero-night::after{background:linear-gradient(180deg,rgba(9,11,32,0.22) 0%,rgba(9,11,32,0.68) 50%,rgba(6,8,24,0.97) 100%)}'
    + '.insp-hero.insp-hero-night .insp-tag{color:var(--palette-purple,#c4b5fd);background:rgba(139,92,246,0.22);border-color:rgba(139,92,246,0.45)}'
    + '.insp-hero.insp-hero-night .insp-chip{background:rgba(9,11,32,0.6)}'
    + '.insp-tag{display:inline-block;font-size:9.5px;color:var(--accent,#06b6d4);background:rgba(6,182,212,0.18);border:1px solid rgba(6,182,212,0.35);padding:4px 10px;border-radius:99px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;width:fit-content;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}'
    + '.insp-title{font-family:Sora,sans-serif;font-weight:850;font-size:18px;line-height:1.25;margin:0;color:var(--text-primary,#f8fafc);letter-spacing:-0.3px}'
    + '.insp-sub{font-size:11.5px;color:var(--text-secondary,#cbd5e1);margin:0;line-height:1.5;font-weight:500}'
    + '.insp-title-html{font-family:Sora,sans-serif;font-size:14px;font-weight:600;color:#f8fafc;line-height:1.5;text-shadow:0 1px 2px rgba(2,6,23,0.75),0 2px 10px rgba(2,6,23,0.35)}'
    + '.insp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;margin-bottom:2px}'
    + '.insp-chip{display:inline-flex;align-items:center;background:rgba(7,10,19,0.55);border:1px solid rgba(255,255,255,0.10);padding:4px 10px;border-radius:99px;font-size:10px;color:var(--text-primary,#e2e8f0);font-weight:600;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}'
    + '.insp-card-cta-row{display:flex;align-items:center;gap:10px;margin-top:10px;flex-wrap:wrap}'
    + '.insp-mini-emoji{font-size:16px;line-height:1}'
    + '.insp-mini-title{flex:1;font-size:11px;font-weight:700;color:var(--text-primary,#f8fafc);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}'
    + '.insp-mini-cta{color:var(--accent,#06b6d4);font-weight:800;margin-left:auto}'
    + '.insp-highlight-val{color:#67e8f9;font-weight:800;text-shadow:0 1px 2px rgba(2,6,23,0.6)}'
    + '.insp-highlight-loc{color:#ddd6fe;font-weight:800;text-shadow:0 1px 2px rgba(2,6,23,0.6)}'
    + '.inspiration-travel-pill{font-size:10px;color:var(--text-secondary,#94a3b8);margin-bottom:6px;font-weight:600}'
    + '.insp-cta-arrow{font-size:10px}'
    // ✏️ Create plan CTA is GREEN (user request): the action invites the user
    // to start building the plan, so it uses the success/commit palette
    // instead of the generic cyan .ul-cta--solid. Scoped to the widget so
    // other surfaces sharing .ul-cta keep their default tint.
    + '.insp-widget #insp-widget-cta{background:linear-gradient(135deg,var(--success,#10b981),#059669);border:none;color:#fff;box-shadow:0 2px 8px rgba(16,185,129,0.28)}'
    + '.insp-widget #insp-widget-cta:hover{filter:brightness(1.08);box-shadow:0 4px 14px rgba(16,185,129,0.42)}'
    + '.insp-retry-btn{display:inline-flex;align-items:center;gap:4px;margin-top:8px;padding:6px 14px;font-size:9px;font-weight:800;border-radius:99px;border:1px solid rgba(255,255,255,0.12);background:rgba(6,182,212,0.12);color:var(--accent,#06b6d4);cursor:pointer;transition:all 0.15s ease}'
    + '.insp-retry-btn:hover{background:rgba(6,182,212,0.20);border-color:rgba(255,255,255,0.20);transform:translateY(-1px)}'
    + '.insp-loading{flex:1;border-radius:12px;background:linear-gradient(135deg,rgba(167,139,250,0.10),rgba(6,182,212,0.06)),#0f172a;min-height:124px;padding:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:var(--text-secondary,#94a3b8);position:relative;overflow:hidden}'
    + '.insp-loading::before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 20%,rgba(255,255,255,0.08) 45%,transparent 70%);transform:translateX(-100%);animation:inspLoadingSweep 1.8s ease-in-out infinite}'
    + '.insp-loading-label{font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase;position:relative;z-index:1}'
    + '.insp-loading-ring{width:24px;height:24px;border:2px solid rgba(167,139,250,0.25);border-top-color:var(--palette-purple,#a78bfa);border-radius:50%;animation:inspLoadingSpin 0.8s linear infinite;position:relative;z-index:1}'
     + '.insp-error-msg{margin:0 0 6px 0;font-size:11px;line-height:1.5;text-align:center}'
     + '.insp-error{flex:1;min-height:124px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:16px;color:var(--text-secondary,#94a3b8);font-size:11px;line-height:1.5;gap:4px}'
     + '.insp-error-detail{margin:0;font-size:10px;color:var(--text-tertiary,#64748b);line-height:1.4}'
    + '@keyframes inspLoadingSweep{to{transform:translateX(100%)}}'
    + '@keyframes inspLoadingSpin{to{transform:rotate(360deg)}}'
    + '@media (prefers-reduced-motion:reduce){.insp-hero{transition:none !important}.insp-loading::before,.insp-loading-ring{animation:none}}';

  // ── Unsplash fallback pool — used when inspiration data has no photo ──
  // Prefers the centralized window.UNSPLASH_ASSETS (build-time inlined from
  // fixtures/unsplash-assets.json5). Falls back to a hardcoded adventure pool
  // for SSR/test environments where the asset pool is unavailable.
  var UNSPLASH_FALLBACK = [
    'https://images.unsplash.com/photo-1505765050516-f72dcac9c60e?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1501555088652-021faa106b9b?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1454496522488-7a8e488e8606?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1465447142348-e9952c393450?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1500964757637-c85e8a162699?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=800&q=80',
    'https://images.unsplash.com/photo-1500534623283-312aade485b7?auto=format&fit=crop&w=800&q=80',
  ];

  function _getUnsplashPool() {
    var pool = [];
    try {
      if (typeof window !== 'undefined' && window.UNSPLASH_ASSETS && window.UNSPLASH_ASSETS.inspiration) {
        var insp = window.UNSPLASH_ASSETS.inspiration;
        if (Array.isArray(insp.fallbacks)) pool = pool.concat(insp.fallbacks);
        if (Array.isArray(insp.newMoon)) pool = pool.concat(insp.newMoon);
        if (Array.isArray(insp.fullMoon)) pool = pool.concat(insp.fullMoon);
        if (Array.isArray(insp.quarterMoon)) pool = pool.concat(insp.quarterMoon);
        if (Array.isArray(insp.magicHour)) pool = pool.concat(insp.magicHour);
        if (insp.seasons) {
          Object.keys(insp.seasons).forEach(function (k) { pool.push(insp.seasons[k]); });
        }
      }
      if (Array.isArray(window.ADVENTURE_IMAGES)) pool = pool.concat(window.ADVENTURE_IMAGES);
    } catch (_) {}
    return pool.length > 0 ? pool : UNSPLASH_FALLBACK;
  }

  function _pickUnsplash() {
    var pool = _getUnsplashPool();
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function _isRenderableImage(value) {
    if (typeof value !== 'string') return false;
    var trimmed = value.trim();
    return trimmed.length > 0 && trimmed !== 'null' && trimmed !== 'undefined' && trimmed !== 'false';
  }

  function _safeBgUrl(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '%22')
      .replace(/'/g, '%27');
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

  // The activity chip's ONE icon and label. `choice.activity` reaches the card
  // as the app's stored label ('Hiking 🏔️'), and the chip used to print a
  // hardcoded 🏃 followed by that label with its trailing emoji still on it —
  // the strip regex only matched a lone surrogate pair, and U+1F3D4 is followed
  // by U+FE0F, so it never matched (user report: "🏃 Hiking 🏔️", both icons).
  // Every pictograph (plus its variation selector / joiner) is removed here, and
  // the glyph comes from GearKit.ACT_BASE_ICONS — the same four the rest of the
  // app uses — so each activity reads with one right icon.
  var INSP_ACT_KEYS = { hiking: 'Hiking', walking: 'Walking', cycling: 'Cycling', running: 'Running' };
  var INSP_ACT_ICONS = { walking: '🚶', hiking: '🏔️', cycling: '🚴', running: '🏃' };
  // Emoji stripping by CODE POINT, not a regex character class: the ranges ARE
  // the rule, and an escape-heavy class is easy to double so that it quietly
  // matches letters instead — which turns "Hiking" into "Hk" and leaves the
  // chip with no activity key at all.
  function _inspStripEmoji(str) {
    var chars = Array.from ? Array.from(str) : String(str).split('');
    var out = '';
    for (var i = 0; i < chars.length; i++) {
      var cp = chars[i].codePointAt(0);
      var pictograph = (cp >= 0x1F000 && cp <= 0x1FAFF)
        || (cp >= 0x2190 && cp <= 0x23FF)
        || (cp >= 0x2460 && cp <= 0x27BF)
        || (cp >= 0x2900 && cp <= 0x2BFF)
        || (cp >= 0xFE00 && cp <= 0xFE0F)
        || cp === 0x200D || cp === 0x20E3
        || (cp >= 0xE0020 && cp <= 0xE007F);
      if (!pictograph) out += chars[i];
    }
    return out;
  }
  function _inspActivityChip(activity) {
    var text = _inspStripEmoji(String(activity == null ? '' : activity))
      .replace(/ {2,}/g, ' ')
      .trim();
    var lower = text.toLowerCase();
    // Match the activity by CODE POINT, not by spelled-out stems: the value
    // comes from storage/config and may carry invisible formatting, and a
    // substring test adds a second thing that can silently stop matching.
    // hik / wal / cyc / bik / run
    var c0 = lower.charCodeAt(0), c1 = lower.charCodeAt(1), c2 = lower.charCodeAt(2);
    var key = (c0 === 104 && c1 === 105 && c2 === 107) ? 'hiking'
      : (c0 === 119 && c1 === 97 && c2 === 108) ? 'walking'
      : (c0 === 99 && c1 === 121 && c2 === 99) ? 'cycling'
      : (c0 === 98 && c1 === 105 && c2 === 107) ? 'cycling'
      : (c0 === 114 && c1 === 117 && c2 === 110) ? 'running' : '';
    if (!key) {
      return { icon: '🏃', label: text || _t('dashboard.widget.inspiration.activity.hiking', 'Hiking') };
    }
    var kit = (typeof window !== 'undefined') ? window.GearKit : null;
    var kitKey = key === 'walking' ? 'walk' : key;
    var icon = (kit && kit.ACT_BASE_ICONS && kit.ACT_BASE_ICONS[kitKey]) || INSP_ACT_ICONS[key] || '🏃';
    return { icon: icon, label: _t('dashboard.widget.inspiration.activity.' + key, INSP_ACT_KEYS[key]) };
  }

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

  // ── Local-storage discovery reader (real photos for the Inspiration card) ──
  // DiscoveryPanel stores browsed destinations in `td_discovery_places` with an
  // `image` field (real Unsplash URL when the spot was populated by the server).
  // We merge these with favourites so the Inspiration hero previews a real
  // photo even when the user has not yet favorited the place.
  function _readPlacesByKey(key) {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return [];
      var raw = window.localStorage.getItem(key);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) { return []; }
  }

  // getPlaces(opts) — optional per-source plugin gates (user request 2026-09:
  // surfaces must not show ideas owned by plugins that are unavailable).
  //   opts.gates = { discovery, locations, map }
  // Defaults to ALL sources on, so the compact widget's existing call sites
  // are unchanged; the Inspiration Full panel passes the live plugin gates.
  //   - favourites (appDataStore + td_favourite_places) → `locations`
  //   - td_discovery_places → `discovery`
  //   - td_saved_places → `map`
  function getPlaces(opts) {
    opts = opts || {};
    var gates = opts.gates || {};
    var gDiscovery = gates.discovery !== false;
    var gLocations = gates.locations !== false;
    var gMap = gates.map !== false;
    var merged = [];
    var seen = {};
    var source;
    function _getLat(p) {
      if (p.coords && p.coords.lat != null) return p.coords.lat;
      if (p.lat != null) return p.lat;
      return '';
    }
    function _getLon(p) {
      // Lon fallback through the messy alias chain: coords.lon first, then
      // coords.lng (some panels serialize as `lng`), then top-level lon/lng.
      if (p.coords) {
        if (p.coords.lon != null) return p.coords.lon;
        if (p.coords.lng != null) return p.coords.lng;
      }
      if (p.lon != null) return p.lon;
      if (p.lng != null) return p.lng;
      return '';
    }
    function _coordKey(p) {
      var name = String(p.name || p.title || p.locationName || '').trim().toLowerCase();
      var lat = _getLat(p);
      var lon = _getLon(p);
      // Normalize coords to 4-decimal precision (~11m grid) so "47" vs "47.0"
      // dedupe identically — pickFeatured's date-seeded modulo would otherwise
      // pick both for the same place at different precision levels.
      var latKey = (typeof lat === 'number') ? (Math.round(lat * 10000) / 10000) : String(lat);
      var lonKey = (typeof lon === 'number') ? (Math.round(lon * 10000) / 10000) : String(lon);
      return name + '|' + latKey + ',' + lonKey;
    }
    function pushAll(arr, cap) {
      // Walk newest-first when cap is set: td_discovery_places appends on every
      // radius search, so cap to the last 30 to keep mount-time parse bounded
      // even after months of exploration (would otherwise grow to 200+ entries).
      var start = Math.max(0, arr.length - (cap || arr.length));
      for (var i = start; i < arr.length; i++) {
        var p = arr[i];
        if (!p || !(p.name || p.title || p.locationName)) continue;
        var key = _coordKey(p);
        if (seen[key]) continue;
        seen[key] = true;
        merged.push(p);
      }
    }
    // Priority: appDataStore (canonical) > td_favourite_places > td_discovery_places > td_saved_places.
    try {
      if (gLocations && typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getFavourites === 'function') {
        source = window.appDataStore.getFavourites();
        if (Array.isArray(source) && source.length > 0) pushAll(source);
      }
    } catch (_) {}
    if (gLocations) pushAll(_readPlacesByKey('td_favourite_places'));
    if (gDiscovery) pushAll(_readPlacesByKey('td_discovery_places'), 30);
    if (gMap) pushAll(_readPlacesByKey('td_saved_places'));
    return merged;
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
    // Discovery + Favourites historically used different image field names
    // (`image`, `img`, `imgUrl`, `imageUrl`, `photoUrl`, `photo`). Walk the
    // candidate list in canonical order so the Inspiration hero always
    // prefers a real photo when any field is populated.
    var imgUrl = (typeof place.image === 'string' && _isRenderableImage(place.image)) ? place.image
               : (typeof place.img === 'string' && _isRenderableImage(place.img)) ? place.img
               : (typeof place.imgUrl === 'string' && _isRenderableImage(place.imgUrl)) ? place.imgUrl
               : (typeof place.imageUrl === 'string' && _isRenderableImage(place.imageUrl)) ? place.imageUrl
               : (typeof place.photoUrl === 'string' && _isRenderableImage(place.photoUrl)) ? place.photoUrl
               : (typeof place.photo === 'string' && _isRenderableImage(place.photo)) ? place.photo
               : '';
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
        // Gate on the map plugin: saved routes live under the map plugin,
        // so if it is disabled the source must stay hidden.
        var mapEnabled = true;
        try {
          if (typeof window.globalIsPluginEnabled === 'function') {
            mapEnabled = !!window.globalIsPluginEnabled('map');
          } else {
            mapEnabled = window.localStorage.getItem('plugin_map') !== 'false';
          }
        } catch (_) { mapEnabled = false; }
        if (!mapEnabled) return [];
        var raw = window.localStorage.getItem('td_saved_routes');
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr) && arr.length > 0) return arr;
        }
      }
    } catch (_) {}
    return [];
  }

  // RT-4: a non-numeric route.distance threw on `.toFixed` and dropped the
  // whole saved-route card from the feed. Coerce, and format through the
  // canonical Units module so the card matches the panel.
  function _fmtRouteKm(v) {
    var n = (typeof v === 'number') ? v : parseFloat(v);
    if (!isFinite(n)) return '';
    try {
      if (typeof window !== 'undefined' && window.Units
          && typeof window.Units.formatDistance === 'function') {
        return window.Units.formatDistance(n, { inKm: true });
      }
    } catch (_) { /* fall through to metric */ }
    return (Math.round(n * 10) / 10).toFixed(1) + ' km';
  }

  function formatRoute(route) {
    if (!route) return null;
    var name = route.name || 'Untitled Route';
    var activity = route.activity || 'hiking';
    var emoji = (activity === 'hiking' ? '⛰️' : activity === 'cycling' ? '🚴' : activity === 'running' ? '🏃' : activity === 'walking' ? '🚶' : '📍');
    var dist = _fmtRouteKm(route.distance);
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
        var proceed = function () {
          try {
            var draft = _buildDraft(data);
            // The row's chips are fitted where they render; this panel's own
            // Create-plan CTA hands its draft straight to the designer, so the
            // seed is fitted here too (user request 2026-11-18: "check the
            // Inspiration ideas panel's own chips for the same unfeseable-
            // parameter risk"). One seam owns the arithmetic.
            if (draft && typeof window.tdFitIdeaDraft === 'function') {
              try { window.tdFitIdeaDraft(draft); } catch (_) { /* the seed stands */ }
            }
            // Designer prefill seam: hand the SEED to the mount, which hydrates
            // it — INCLUDING activity/distance/trip name — instead of mounting
            // a fresh blank form. The mount consumes + clears the flag (same
            // pattern as __tdResumePending). Shared with the Trip Details
            // summary's "Plan similar trip" CTA, which hands its seed over the
            // same way (window._sharedPanel.planTripFromRecord).
            //
            // In memory ONLY (user report): this used to write the seed to
            // `td_shell_designer_draft`, which made an abandoned prefill read as
            // a CREATED trip to every reader. That key now holds created trips
            // alone (the marker contract in js/views/trip-designer/draft.mjs).
            // No finally-backstop needed either: nothing async happens between
            // setting the flag and the synchronous mode flip that mounts the
            // designer — the mount clears it on the same tick it reads it.
            if (typeof window !== 'undefined') { window.__tdInspirationDraft = draft; }
            _navigateToDesigner();
          } catch (_) {}
        };
        // Single source of truth: the shared create-trip gate
        // (globalConfirmTripCreation, ModalsController) shows the discard
        // confirmation when an active trip exists, then runs proceed()
        // AFTER the canonical teardown — so the new draft is written to a
        // clean slate. Falls back to proceeding directly when the gate is
        // unavailable (e.g. pre-gate test sandboxes).
        if (typeof window !== 'undefined' && typeof window.globalConfirmTripCreation === 'function') {
          window.globalConfirmTripCreation(proceed);
        } else {
          proceed();
        }
      });
    }
  }

  // The Inspiration config (source toggles) opens from the extension tile's
  // Configure button (globalRightInspector.mountPanel('inspiration-config')) —
  // the legacy ⚙ header button was removed as redundant (2026-08-09).
  function _headerHtml() {
    return window.BaseWidget.header('✨', 'Inspiration', null, {
      titleId: 'insp-widget-title',
      i18nKey: 'widget.title.inspiration'
    });
  }

  function _buildLoadingMarkup() {
    return '<style>' + INSP_CSS + '</style>' +
      window.BaseWidget.container(
        _headerHtml() +
        // The mini-preview spans carry the same data-bind hooks as the
        // fallback-data path so _renderChoice() can sync the collapsed
        // mini state when the generator resolves — without them the mini
        // stayed stuck on "Loading inspiration…" forever (user report:
        // "inspiration widget mini version only says loading").
        '<div class="widget-mini-preview" aria-hidden="true">' +
          '<span class="insp-mini-emoji" data-bind="insp-mini-emoji"><svg class="ul-ico-svg insp-mini-spark" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"></path><path d="M19 4v3"></path><path d="M20.5 5.5h-3"></path></svg></span>' +
          '<span class="insp-mini-title" data-bind="insp-mini-title">' + _t('dashboard.widget.inspiration.loading', 'Loading inspiration…') + '</span>' +
        '</div>' +
        '<div class="insp-loading" id="insp-hero-root" role="status" aria-live="polite" aria-label="' + _t('dashboard.widget.inspiration.loading', 'Loading inspiration') + '">' +
          '<span class="insp-loading-ring" aria-hidden="true"></span>' +
          '<span class="insp-loading-label">' + _t('dashboard.widget.inspiration.loadingLabel', 'Preparing your next idea…') + '</span>' +
        '</div>',
        'featured insp-widget insp-widget--loading',
        { labelledBy: 'insp-widget-title' }
      );
  }

  function _detectLocale() {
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

  // Home coords for the 📍 chip label — used to detect when an idea's place IS
  // the user's own base location. Resolves via canonical store and legacy keys.
  function _homeCoords() {
    try {
      if (typeof window !== 'undefined' && window.globalLocationStore && typeof window.globalLocationStore.getHomeLocationFlat === 'function') {
        var flat = window.globalLocationStore.getHomeLocationFlat();
        if (flat && typeof flat.lat === 'number') {
          var lon = (typeof flat.lon === 'number') ? flat.lon : (typeof flat.lng === 'number' ? flat.lng : null);
          if (typeof lon === 'number') return { lat: flat.lat, lon: lon };
        }
      }
    } catch (_) {}
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('user_location_coords');
        if (raw && raw !== 'null') {
          var parsed = JSON.parse(raw);
          if (parsed && typeof parsed.lat === 'number') {
            var lon2 = (typeof parsed.lon === 'number') ? parsed.lon : (typeof parsed.lng === 'number' ? parsed.lng : null);
            if (typeof lon2 === 'number') return { lat: parsed.lat, lon: lon2 };
          }
        }
        var legacy = window.localStorage.getItem('td_home_location');
        if (legacy) {
          var l = JSON.parse(legacy);
          if (l && typeof l.lat === 'number') {
            var lon3 = (typeof l.lon === 'number') ? l.lon : (typeof l.lng === 'number' ? l.lng : null);
            if (typeof lon3 === 'number') return { lat: l.lat, lon: lon3 };
          }
        }
      }
    } catch (_) {}
    return null;
  }

  // 📍 chip label (user request 2026-09): a place that is really the user's
  // own base location must read "Your location" — never a bare coordinate
  // ("38.9838, -3.9305"). Coordinate-named places, the "Current Base"
  // placeholder, or a place within ~0.5 km of the stored home coords all
  // collapse to the same friendly label; real destinations keep their
  // city-ish short name.
  function _chipLocationLabel(place) {
    if (!place || !place.name) return '';
    var n = String(place.name);
    var trimmed = n.trim();
    if (/^\s*-?\d+\.?\d*\s*,\s*-?\d+\.?\d*\s*$/.test(trimmed) ||
        trimmed === 'Current Base' || trimmed === 'Base') {
      return _t('panel.map.locationPin', 'Your location');
    }
    var hc = _homeCoords();
    if (hc && place.lat != null && place.lon != null) {
      var pLat = Number(place.lat);
      var pLon = Number(place.lon);
      if (isFinite(pLat) && isFinite(pLon) &&
          Math.abs(pLat - hc.lat) < 0.005 && Math.abs(pLon - hc.lon) < 0.005) {
        return _t('panel.map.locationPin', 'Your location');
      }
    }
    var short = n.split(',')[0].trim();
    return short || n;
  }

  function _inspIsLocalTravel(label){
    try { var txt=String(label||'').replace(/<[^>]+>/g,''); var local=_t('dashboard.widget.inspiration.local','Local'); return txt.indexOf('Local')!==-1 || (local && txt.indexOf(local)!==-1); } catch(_){ return String(label||'').indexOf('Local')!==-1; }
  }
  function _t(key, fallback) {
    var value = fallback || key;
    try {
      var dict = (typeof window !== 'undefined' && window.i18nDict) ? window.i18nDict : null;
      var entry = dict && dict[key];
      var locale = _detectLocale();
      if (entry && typeof entry === 'object') value = entry[locale] || entry.en || value;
    } catch (_) {}
    return value;
  }

  function _reasonText(reasonKey) {
    var key = 'dashboard.widget.inspiration.reason.' + (reasonKey || 'unknown');
    return _t(key, _t('dashboard.widget.inspiration.reason.unknown', 'Check your connection and try again.'));
  }

  function _buildErrorMarkup() {
    var reasonKey = (typeof window !== 'undefined' && window.__tdInspirationErrorReason) ? window.__tdInspirationErrorReason : 'unknown';
    var reasonText = _reasonText(reasonKey);
    var errorText = _t('dashboard.widget.inspiration.error', 'Could not load inspiration right now.');
    var retryText = _t('dashboard.widget.inspiration.retry', 'Try again');
    // The error state keeps a .widget-mini-preview block so the collapsed
    // mini never shows an empty body after the load timeout — the mini
    // title reuses the existing retry copy (translated by the i18n walker).
    return '<style>' + INSP_CSS + '</style>' +
      window.BaseWidget.container(
        _headerHtml() +
        '<div class="widget-mini-preview" aria-hidden="true">' +
          '<span class="insp-mini-emoji"><svg class="ul-ico-svg insp-mini-spark" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"></path><path d="M19 4v3"></path><path d="M20.5 5.5h-3"></path></svg></span>' +
          '<span class="insp-mini-title">' + retryText + '</span>' +
        '</div>' +
        '<div class="insp-error" role="status" aria-live="polite">' +
          '<p class="insp-error-msg">' + errorText + '</p>' +
          '<p class="insp-error-detail">' + reasonText + '</p>' +
          '<button type="button" class="insp-retry-btn" id="insp-retry-btn">' + retryText + '</button>' +
        '</div>',
        'empty insp-widget',
        { labelledBy: 'insp-widget-title' }
      );
  }

  function _bindRetry(slotEl, props) {
    var btn = slotEl.querySelector('#insp-retry-btn');
    if (btn && !btn.dataset.inspRetryWired) {
      btn.dataset.inspRetryWired = 'true';
      btn.addEventListener('click', function () {
        mountInspirationWidget(slotEl, props);
      });
    }
  }

  function _renderChoice(slotEl, choice) {
    if (!slotEl || !choice) return;
    var hero = slotEl.querySelector('#insp-hero-root');
    if (!hero) return;

    // The loading shell owns the outer container class `insp-widget--loading`;
    // _renderChoice replaces the inner hero only, so drop the stale loading
    // class from the container once real content is being painted (prevents a
    // stuck loading state/flash when the hero has already rendered).
    var _loadingRoot = slotEl.querySelector('.insp-widget--loading');
    if (_loadingRoot && _loadingRoot.classList && typeof _loadingRoot.classList.remove === 'function') {
      _loadingRoot.classList.remove('insp-widget--loading');
    }

    // `badge` is the stable English family keyword the category filter matches
    // on; `badgeLabel` is the display string, which is translated.
    var tag = choice.badgeLabel || choice.badge || _t('dashboard.widget.inspiration.badge.default', '💡 INSPIRATION');
    var rawText = choice.text || '';

    // Hide redundant "FROM X TO X" lines for local trips
    var fromToHtml = '';
    if (choice.fromTo) {
      var match = choice.fromTo.match(/^FROM\s+(.+)\s+TO\s+(.+)$/i);
      if (!(match && match[1].trim().toLowerCase() === match[2].trim().toLowerCase())) {
        fromToHtml = '<div class="inspiration-travel-pill">' + choice.fromTo + '</div>';
      }
    }

    // Priority: generator's choice.img → place.image → place.img → place.imgUrl → place.imageUrl → Unsplash fallback.
    // Discovery places store the canonical field as `image`, while historically
    // favourite writes used `img`-prefixed aliases — read in canonical order so
    // the Inspiration hero previews a real photo whenever any field is set.
    var imgUrl = _isRenderableImage(choice.img) ? choice.img
              : (choice.place && _isRenderableImage(choice.place.image) ? choice.place.image
              : (choice.place && _isRenderableImage(choice.place.img) ? choice.place.img
              : (choice.place && _isRenderableImage(choice.place.imgUrl) ? choice.place.imgUrl
              : (choice.place && _isRenderableImage(choice.place.imageUrl) ? choice.place.imageUrl
              : (choice.place && _isRenderableImage(choice.place.photoUrl) ? choice.place.photoUrl
              : '')))));

    // Fallback to a random Unsplash adventure photo when no image from data.
    // Only the URL is inline (data-driven). Size / position / repeat stay on
    // the .insp-hero CSS class so the stylesheet is the single source of truth.
    var bgUrl = _isRenderableImage(imgUrl) ? imgUrl : _pickUnsplash();
    hero.style.backgroundImage = "url('" + _safeBgUrl(bgUrl) + "')";

    // Night-sky treatment for moon-themed ideas (badge carries MOON): the card
    // gets the deep-indigo scrim + violet tag so it reads as a stargazing moment.
    var isNight = !!(choice.badge && /MOON/i.test(choice.badge));
    // The canonical path renders INTO the .insp-loading shell, so that class must
    // be swapped to .insp-hero for the real scrim/overlay/cover styles to apply
    // (pre-existing quirk: the featured card never got .insp-hero). Surgical swap
    // keeps any other classes set elsewhere (classList.replace is safe when the
    // source class is absent).
    if (hero.classList && typeof hero.classList.replace === 'function') {
      hero.classList.replace('insp-loading', 'insp-hero');
    } else {
      hero.className = 'insp-hero';
    }
    if (isNight && hero.classList && typeof hero.classList.add === 'function') {
      hero.classList.add('insp-hero-night');
    } else if (isNight) {
      hero.className = 'insp-hero insp-hero-night';
    }

    // Extract data for accent chips
    var locName = choice.place ? _chipLocationLabel(choice.place) : '';
    var distMatch = rawText.match(/<span[^>]*class="insp-highlight-val"[^>]*>([^<]+)<\/span>/);
    var distVal = distMatch ? distMatch[1] : '';

    // ── Accent chips row (uses .insp-chips + .insp-chip classes for blurred pill design) ──
    var chipsHtml = '<div class="insp-chips">';
    if (locName) {
      chipsHtml += '<span class="insp-chip">📍 ' + locName + '</span>';
    }
    if (distVal) {
      chipsHtml += '<span class="insp-chip">📏 ' + distVal + '</span>';
    } else if (choice.travelLabel && !_inspIsLocalTravel(choice.travelLabel)) {
      var strippedLabel = choice.travelLabel.replace(/<[^>]+>/g, '').replace(/^[📍🔭📏\s]+/, '').trim();
      if (strippedLabel) {
        chipsHtml += '<span class="insp-chip">🔭 ' + strippedLabel + '</span>';
      }
    }
    if (choice.activity) {
      var actChip = _inspActivityChip(choice.activity);
      chipsHtml += '<span class="insp-chip">' + actChip.icon + ' ' + actChip.label + '</span>';
    }
    if (choice.time && String(choice.time) !== '0' && String(choice.time) !== '') {
      var t = String(choice.time);
      var needsDay = (t.indexOf('day') === -1 && t.indexOf('hr') === -1 && t.indexOf('min') === -1 && t.indexOf('día') === -1);
      // `_t` looks a key up and returns the dictionary string VERBATIM — it has
      // no variable interpolation, so passing `{n}` as a third argument left
      // the literal placeholder on screen ("⏱️ {n} days"). Substitute after the
      // lookup, and use the singular entry for a one-day idea instead of
      // printing "1 days".
      if (needsDay) {
        t = (t === '1')
          ? _t('dashboard.widget.inspiration.day.one', '1 day')
          : _t('dashboard.widget.inspiration.day.many', '{n} days').replace('{n}', t);
      }
      chipsHtml += '<span class="insp-chip">⏱️ ' + t + '</span>';
    }
    chipsHtml += '</div>';

    // Single-column layout: title/desc, chips, and CTA stack vertically.
    // The CTA row is a wrapper (.insp-cta-row) for consistent spacing.
    var planCta = _t('dashboard.widget.inspiration.planCta', 'Plan This Trip');
    var createCta = _t('dashboard.widget.inspiration.createCta', 'Start trip');
    var ctaAria = _t('dashboard.widget.inspiration.ctaAria', 'View trip inspiration details');
    hero.innerHTML =
      '<div class="insp-content">' +
        '<span class="insp-tag">' + tag + '</span>' +
        '<div class="insp-title-html">' + rawText + '</div>' +
        fromToHtml +
        chipsHtml +
        '<div class="insp-cta-row">' +
          '<button type="button" class="ul-cta ul-cta--solid" id="insp-widget-cta" aria-label="' + ctaAria + '">' +
            (_inspIsLocalTravel(choice.travelLabel) ? createCta : planCta) + ' <span class="insp-cta-arrow">→</span>' +
          '</button>' +
        '</div>' +
      '</div>';

    _bindCta(slotEl, choice);

    // The loading shell is a status region labelled "Loading inspiration…";
    // once the idea is painted that label is stale and every repaint of the
    // card re-announced it (the shipped DOM kept aria-label="Loading
    // inspiration…" on a fully rendered card). Speak the painted idea instead.
    if (typeof hero.setAttribute === 'function') {
      var spoken = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      hero.setAttribute('aria-label', (tag ? tag + ': ' : '') + spoken);
    }

    // This slot now holds a painted idea: later overlapping mounts must reuse
    // it instead of replaying the loading shell.
    slotEl.__inspPending = false;
    slotEl.__inspRendered = true;
    slotEl.__inspPaintedLocale = _detectLocale();

    // Keep the collapsed mini-preview in sync with the generated choice
    var miniEmojiEl = slotEl.querySelector('[data-bind=\"insp-mini-emoji\"]');
    if (miniEmojiEl) {
      var _miniEm = choice.emoji || (choice.place && choice.place.emoji) || '';
      if (_miniEm && _miniEm !== '✨') miniEmojiEl.textContent = _miniEm;
      else miniEmojiEl.innerHTML = '<svg class="ul-ico-svg insp-mini-spark" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"></path><path d="M19 4v3"></path><path d="M20.5 5.5h-3"></path></svg>';
    }
    var miniTitleEl = slotEl.querySelector('[data-bind="insp-mini-title"]');
    if (miniTitleEl) {
      var cleanTitle = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      miniTitleEl.textContent = (cleanTitle ? cleanTitle.slice(0, 56) : 'Inspiration') + (cleanTitle.length > 56 ? '…' : '');
    }
  }

  function mountInspirationWidget(slotEl, props) {
    props = props || {};
    if (!slotEl) return;

    // Boot reaches this mount from several overlapping arrange paths (plugin
    // reconcile, widget restore, preferences). Each call used to wipe the card
    // and repaint the loading shell, so the featured hero blinked repeatedly
    // while the first request was still in flight (user report: "flashing
    // multiple times while loading"). One slot owns one request and one paint:
    // a mount is a no-op while its request is pending or while its idea is
    // already on screen, unless something actionable changed — an explicit
    // refresh (props.force / props.data) or the active locale.
    var mountLocale = _detectLocale();
    if (!props.force && !props.data &&
        slotEl.__inspPaintedLocale === mountLocale &&
        (slotEl.__inspPending === true || slotEl.__inspRendered === true) &&
        !!slotEl.innerHTML) {
      return;
    }

    // Each mount owns one request generation. A late callback from an older
    // mount/refresh must never repaint this slot with stale or random content.
    var requestId = (slotEl.__inspRequestId || 0) + 1;
    slotEl.__inspRequestId = requestId;
    if (typeof window !== 'undefined') window.__tdInspirationErrorReason = 'unknown';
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
      slotEl.__inspPending = true;
      slotEl.__inspPaintedLocale = mountLocale;
      slotEl.__inspLoadTimeout = setTimeout(function () {
        if (slotEl.__inspRequestId !== requestId) return;
        slotEl.__inspRequestId += 1;
        slotEl.__inspLoadTimeout = null;
        slotEl.__inspPending = false;
        slotEl.__inspRendered = false;
        slotEl.innerHTML = _buildErrorMarkup();
        _bindRetry(slotEl, props);
      }, 15000);

      window.globalGenerateInspiration(!!props.hasLastAdventure, true, null, function (choice, reason) {
        if (slotEl.__inspRequestId !== requestId) return;
        if (slotEl.__inspLoadTimeout) {
          clearTimeout(slotEl.__inspLoadTimeout);
          slotEl.__inspLoadTimeout = null;
        }
        if (!choice) {
          // If the generator can't produce a contextual idea (e.g. no home/base),
          // still show a usable inspiration card from saved places/routes or a
          // curated fallback instead of a hard error.
          var fallback = null;
          try { fallback = getFeatured(); } catch (_) { fallback = null; }
          if (!fallback) {
            try {
              var c = CURATED[Math.floor(Math.random() * CURATED.length)] || null;
              if (c) {
                fallback = {
                  tag: '✨ ' + _t('dashboard.widget.inspiration.badge.default', 'Inspiration'),
                  title: c.name,
                  sub: c.desc || (c.region ? ('Explore ' + c.name + ' in ' + c.region + '.') : ('Discover ' + c.name + '.')),
                  location: c.region || c.name || '',
                  ctaHref: '#',
                  image: '',
                  emoji: c.emoji || '🏔️'
                };
              }
            } catch (_) { fallback = null; }
          }
          if (fallback) {
            // Render explicit fallback data without re-invoking the generator.
            var _savedGen = window.globalGenerateInspiration;
            try {
              window.globalGenerateInspiration = null;
              mountInspirationWidget(slotEl, { force: true, data: fallback });
            } finally {
              window.globalGenerateInspiration = _savedGen;
            }
            return;
          }
          slotEl.__inspPending = false;
          slotEl.__inspRendered = false;
          if (typeof window !== 'undefined') window.__tdInspirationErrorReason = reason || 'unknown';
          slotEl.innerHTML = _buildErrorMarkup();
          _bindRetry(slotEl, props);
          return;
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
      _bindRetry(slotEl, props);
      return;
    }

    // Explicit fallback data may render without a photo, but it must not
    // introduce a new random image while the canonical source is unavailable.
    var bgUrl = _isRenderableImage(data.image) ? data.image : '';

    var html =
      '<style>' + INSP_CSS + '</style>' +
      window.BaseWidget.container(
        _headerHtml() +
        '<div class="widget-mini-preview">' +
          '<span class="insp-mini-emoji" data-bind="insp-mini-emoji" aria-hidden="true">' + ((data.emoji && data.emoji !== '✨') ? data.emoji : '<svg class="ul-ico-svg insp-mini-spark" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"></path><path d="M19 4v3"></path><path d="M20.5 5.5h-3"></path></svg>') + '</span>' +
          '<span class="insp-mini-title" data-bind="insp-mini-title">' + data.title + '</span>' +
          '<span class="insp-mini-cta" aria-hidden="true">→</span>' +
        '</div>' +
        '<div class="insp-hero" id="insp-hero-root">' +
          '<div class="insp-content">' +
            '<span class="insp-tag" data-bind="insp-tag">' + data.tag + '</span>' +
            '<h2 class="insp-title" data-bind="insp-title">' + data.title + '</h2>' +
            '<p class="insp-sub" data-bind="insp-sub">' + data.sub + '</p>' +
            '<div class="insp-cta-row">' +
              '<button type="button" class="ul-cta ul-cta--solid" id="insp-widget-cta" aria-label="' + _t('dashboard.widget.inspiration.ctaAria', 'View trip inspiration details') + '">' +
                _t('dashboard.widget.inspiration.planCta', 'Plan This Trip') + ' <span class="insp-cta-arrow">→</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>',
        'featured insp-widget',
        { labelledBy: 'insp-widget-title' }
      );

    slotEl.innerHTML = html;

    if (_isRenderableImage(bgUrl)) {
      var hero = slotEl.querySelector('#insp-hero-root');
      if (hero) hero.style.backgroundImage = "url('" + _safeBgUrl(bgUrl) + "')";
    }

    // Keep the collapsed mini-preview in sync with the featured data
    var miniEmojiEl = slotEl.querySelector('[data-bind=\"insp-mini-emoji\"]');
    if (miniEmojiEl) {
      if (data.emoji && data.emoji !== '✨') miniEmojiEl.textContent = data.emoji;
      else miniEmojiEl.innerHTML = '<svg class="ul-ico-svg insp-mini-spark" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 3l1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4z"></path><path d="M19 4v3"></path><path d="M20.5 5.5h-3"></path></svg>';
    }
    var miniTitleEl = slotEl.querySelector('[data-bind="insp-mini-title"]');
    if (miniTitleEl) miniTitleEl.textContent = data.title;

    _bindCta(slotEl, data);

    slotEl.__inspPending = false;
    slotEl.__inspRendered = true;
    slotEl.__inspPaintedLocale = mountLocale;
  }

  function unmountInspirationWidget(slotEl) {
    if (!slotEl) return;
    // Invalidate any in-flight generator callback before clearing the DOM.
    slotEl.__inspRequestId = (slotEl.__inspRequestId || 0) + 1;
    if (slotEl.__inspLoadTimeout) {
      clearTimeout(slotEl.__inspLoadTimeout);
      slotEl.__inspLoadTimeout = null;
    }
    slotEl.__inspPending = false;
    slotEl.__inspRendered = false;
    slotEl.__inspPaintedLocale = null;
    slotEl.innerHTML = '';
  }

  function refreshInspirationWidget(slotEl, data) {
    if (!slotEl) return;
    // An explicit refresh is the one caller allowed to replace a painted idea.
    var props = { force: true };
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
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
// getPlaces/pickFeatured/formatPlace are exported for the Inspiration Full panel
// so both surfaces render the SAME real favourites/discovery data.
export {
  mountInspirationWidget,
  refreshInspirationWidget,
  unmountInspirationWidget,
  getPlaces,
  pickFeatured,
  formatPlace,
  getSavedRoutes,
  formatRoute
};
