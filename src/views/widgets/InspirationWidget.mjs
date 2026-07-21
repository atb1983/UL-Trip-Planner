/**
 * InspirationWidget.mjs — P2.2 PR-N — dashboard Inspiration widget.
 * ================================================================
 *
 * Single Responsibility: render the featured inspiration card
 * (gradient hero with tag + title + sub + CTA). The mockup uses
 * `grid-column: span 2` so this widget occupies 2 grid cells on
 * desktop — it's the "wide" widget in the 6-slot grid.
 *
 * Mount contract (SRP, mirrors DashboardView + P2.1 sibling widgets):
 *   window.mountInspirationWidget(slotEl, props) → fills slot.innerHTML
 *     props.data: override the inspiration object (for tests + manual injection)
 *       shape: { tag, title, sub, location, ctaHref, image }
 *     props.locale: 'en' | 'es' (default: detectLocale())
 *   window.unmountInspirationWidget(slotEl)        → clears slot
 *   window.refreshInspirationWidget(slotEl, data)  → re-mounts with new data
 *
 * Business logic (P3.0 — wired to real data):
 *   - Reads the user's saved favourite places via window.appDataStore.getFavourites()
 *   - If favourites exist, randomly picks one as the featured inspiration card
 *   - If no favourites, falls back to 3 curated destinations (Chamonix, Yosemite, Dolomites)
 *   - The tag, title, sub, and image from the favourite place populate the card
 *   - CTA opens the Favourites panel so the user can explore more
 *
 * Empty state: NONE. This widget always shows a card — either a real favourite
 * or a curated location. There's always something to inspire.
 *
 * Conventions (mirrors DashboardView.mjs + sibling widgets + AGENTS.md):
 *   - NO `import` statements (GAS include-pipeline gotcha).
 *   - NO `export` statements (window-attached; tests use vm.runInContext).
 *   - Auto-attaches to window at module init.
 *
 * Tests: src/views/widgets/InspirationWidget.tests.js
 */

(function () {
  'use strict';

  // ─── Curated fallback destinations (inline — mirrors curated-locations.json5) ──
  // These 3 iconic destinations are shown to users with no saved favourites.
  // Byte-faithful copy of fixtures/curated-locations.json5 locations array.
  var CURATED_FALLBACKS = [
    {
      name: 'Chamonix, FR',
      region: 'French Alps',
      details: 'The heart of the French Alps. Iconic trails and high-alpine views.',
      img: 'https://images.unsplash.com/photo-1535443274868-756b0f070b6e?w=600',
      lat: 45.9237,
      lon: 6.8694,
    },
    {
      name: 'Yosemite, US',
      region: 'California',
      details: 'Vast wilderness and granite monoliths. A must-do for any hiker.',
      img: 'https://images.unsplash.com/photo-1533094689290-30a24b1e4524?w=600',
      lat: 37.8651,
      lon: -119.5383,
    },
    {
      name: 'Dolomites, IT',
      region: 'Italian Alps',
      details: 'Sharp limestone peaks and perfect alpine meadows.',
      img: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=600',
      lat: 46.41,
      lon: 11.84,
    },
  ];

  // ─── Template ────────────────────────────────────────────────────────
  // Single template (no empty state). The w-h header + w-emoji are at the
  // bottom of the card so the gradient hero image fills the top.
  // Mirrors proposal/dashboard_mockup.html lines 469-498 (.insp-hero block).
  // The insp-hero element receives a dynamic style="background-image: ..."
  // via post-render mutation so each favourite's image is used as the hero bg.
  const TEMPLATE =
    '<div class="widget featured insp-widget" role="region" aria-labelledby="insp-widget-title">' +
      '<div class="w-h">' +
        '<span class="w-emoji" aria-hidden="true">✨</span>' +
        '<span class="w-title" id="insp-widget-title" data-i18n="dashboard.widget.inspiration.title"></span>' +
        '<span class="w-meta" data-i18n="dashboard.widget.inspiration.meta"></span>' +
        '<span class="widget-actions">' +
          '<button type="button" class="widget-action-btn insp-refresh-btn" id="insp-refresh-btn" ' +
                  'title="Refresh inspiration" aria-label="Refresh inspiration">🔄</button>' +
          '<button type="button" class="widget-action-btn insp-settings-btn" id="insp-settings-btn" ' +
                  'title="Inspiration settings" aria-label="Inspiration settings">⚙️</button>' +
        '</span>' +
      '</div>' +
      '<div class="insp-hero" id="insp-hero-root">' +
        '<div class="insp-content">' +
          '<span class="insp-tag" data-bind="insp-tag">Featured · North Cascades</span>' +
          '<h2 class="insp-title" data-bind="insp-title">The Maple Pass Loop</h2>' +
          '<p class="insp-sub" data-bind="insp-sub">A 12km ridge traverse through golden larches and granite basins — peak color hits the second week of October.</p>' +
          '<button type="button" class="insp-cta" id="insp-widget-cta" aria-label="View trip inspiration details">' +
            '<span data-i18n="dashboard.widget.inspiration.cta"></span>' +
          '</button>' +
        '</div>' +
      '</div>' +
    '</div>';

  var INSPIRATION_EMOJIS = ['🏔️', '🌲', '⛰️', '🏕️', '🗻', '🌋', '🏝️', '🌄', '🌅', '🏞️'];

  // ─── i18n walker (flat-only, mirrors sibling widgets) ────────────────
  function applyI18n(rootHtml, locale) {
    if (typeof rootHtml !== 'string' || !rootHtml.length) return rootHtml;
    if (typeof window === 'undefined' || !window.i18nDict) return rootHtml;
    const dict = window.i18nDict;
    let out = rootHtml;
    out = out.replace(
      /<([a-z0-9]+)([^>]*?)data-i18n=\"([^\"]+)\"([^>]*)>([\s\S]*?)<\/\1>/gi,
      function (_match, tag, attrsBefore, key, attrsAfter, inner) {
        const value = (dict[key] && (dict[key][locale] || dict[key].en)) || inner || '';
        return '<' + tag + attrsBefore + attrsAfter + '>' + value + '</' + tag + '>';
      }
    );
    return out;
  }

  function detectLocale() {
    if (typeof window === 'undefined') return 'en';
    try {
      const stored = window.localStorage && window.localStorage.getItem('td_locale');
      if (stored === 'en' || stored === 'es') return stored;
    } catch (_) {}
    if (typeof navigator !== 'undefined' && navigator && navigator.language) {
      const lang = String(navigator.language).slice(0, 2).toLowerCase();
      if (lang === 'en' || lang === 'es') return lang;
    }
    return 'en';
  }

  // ─── Data accessors ──────────────────────────────────────────────────

  /**
   * Read the user's saved favourite places from the canonical appDataStore.
   * Falls back to the inline curated destinations when no favourites exist.
   * Returns an array of place objects (may be empty).
   */
  function getPlaces() {
    // Priority 1: appDataStore.getFavourites() — the canonical store.
    try {
      if (typeof window !== 'undefined' && window.appDataStore &&
          typeof window.appDataStore.getFavourites === 'function') {
        var favs = window.appDataStore.getFavourites();
        if (Array.isArray(favs) && favs.length > 0) {
          // Filter out items without a valid name (the card needs at least a title).
          var valid = [];
          for (var fi = 0; fi < favs.length; fi++) {
            if (favs[fi] && (favs[fi].name || favs[fi].title || favs[fi].locationName)) {
              valid.push(favs[fi]);
            }
          }
          if (valid.length > 0) return valid;
        }
      }
    } catch (_) { /* fall through */ }

    // Priority 2: Legacy localStorage key (td_favourite_places) for users
    // whose data hasn't been migrated to appDataStore yet.
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        var raw = window.localStorage.getItem('td_favourite_places');
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
    } catch (_) { /* fall through */ }

    // Priority 3: Inline curated fallbacks (no saved favourites).
    return CURATED_FALLBACKS;
  }

  /**
   * Pick a random place from any source, with a deterministic-ish seed
   * so the user doesn't see the same one on every dashboard mount.
   * Uses a simple day-based hash so the pick changes at most daily.
   */
  function pickFeatured(places) {
    if (!places || places.length === 0) return null;
    // Day-based index: changes daily but stays stable within a day so the
    // user doesn't see a different card on every page load / re-mount.
    var daySeed = 0;
    try {
      var now = new Date();
      daySeed = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
      // XOR with the number of places so users with different-size favourite
      // sets see different cards on the same day (not everyone sees "Chamonix"
      // just because it's Wednesday). The bitwise XOR on (places.length) mixes
      // the day hash with the user's unique place count.
      daySeed = daySeed ^ (places.length * 137);
    } catch (_) {
      daySeed = Math.floor(Math.random() * 99999);
    }
    var idx = daySeed % places.length;
    return places[idx];
  }

  /**
   * Map a place object (from any source) to the inspiration card shape:
   *   { tag, title, sub, location, ctaHref, image }
   */
  function formatPlace(place) {
    if (!place) return null;

    var name = place.name || place.title || place.locationName || 'Unknown destination';
    var region = place.region || place.country || '';
    var details = place.details || place.excerpt || place.description || '';
    var imgUrl = place.img || place.image || place.imageUrl || '';
    var icon = place.icon || '';
    var tags = place.tags || [];

    // Build the tag line: "Saved · Region" or "Featured · Region"
    var tag = '';
    if (tags.length > 0) {
      tag = tags.slice(0, 2).join(' · ');
    } else if (region) {
      tag = region;
    }
    if (tag) {
      tag = '✨ ' + tag;
    } else {
      tag = '✨ Saved location';
    }

    // Fallback description when the place has no excerpt/details.
    var sub = details;
    if (!sub) {
      sub = region ? ('Explore ' + name + ' in ' + region + '.') : ('Discover ' + name + '.');
    }

    // Build CTA href from available links.
    var ctaHref = place.ctaHref || place.wiki || place.link || place.url || '#';

    return {
      tag: tag,
      title: name,
      sub: sub,
      location: region || name,
      ctaHref: ctaHref,
      image: imgUrl,
      icon: icon,
      placeId: place.id || place._id || null,
    };
  }

  // ─── Service accessor ────────────────────────────────────────────────
  // Returns a formatted inspiration object from real data or curated fallback.
  function getFeatured() {
    var places = getPlaces();
    var pick = pickFeatured(places);
    return formatPlace(pick);
  }

  // ─── Global inspiration adapter ─────────────────────────────────────
  // The dashboard hero reuses the rich, real-data pipeline from the global
  // Component_Inspiration (favourites + discovery places + astro/moon events +
  // golden-hour + weighted-random activity ideas) instead of rendering its own
  // poverty-stricken "favourite name" card. globalGenerateInspiration() builds
  // the choice and (since P-) fires onChoice(choice) with the resolved object.
  // We adapt that choice into the dashboard's .insp-hero / .insp-tag /
  // .insp-title / .insp-sub structure and set the hero background image.
  function applyGlobalChoice(slotEl, choice) {
    if (!slotEl || !choice) return;

    // Strip the highlight spans from choice.text into plain copy so the
    // dashboard .insp-sub <p> stays readable (the legacy card relies on the
    // insp-highlight-* spans for color; the dashboard hero uses a single
    // muted sub-line). Collapse the leading "Hey! " chatter too.
    function _plainText(html) {
      if (!html) return '';
      var tmp = String(html)
        .replace(/<span class="insp-highlight-[^"]*">/g, '')
        .replace(/<\/span>/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&#39;/g, "'").replace(/&quot;/g, '"')
        .replace(/^Hey!\s*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      return tmp;
    }

    // Tag: keep the human badge (e.g. "🌑 NEW MOON — DARK SKY"). Fall back to
    // a generic ✨ line so the hero never renders an empty tag.
    var tag = (choice.badge || '').trim() || '✨ Daily inspiration';

    // Title: prefer the destination name (split off the country/region tail).
    var placeName = choice.place && choice.place.name ? choice.place.name : '';
    var title = placeName.split(',')[0].trim() || _plainText(choice.text).slice(0, 40);

    // Sub: the de-markedup inspiration copy.
    var sub = _plainText(choice.text);
    if (!sub) {
      sub = placeName ? ('Wanna explore ' + placeName + '?') : 'A fresh idea is ready for you.';
    }

    var setText = function (sel, val) {
      var el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val || '');
    };
    setText('insp-tag', tag);
    setText('insp-title', title);
    setText('insp-sub', sub);

    // Hero background image (mirrors the mount() image layer so gradients
    // still vignette the photo). Choice.img is already escaped by the
    // renderer, but re-quote " defensively for the url() context.
    var heroEl = slotEl.querySelector('#insp-hero-root');
    var imgUrl = choice.img || '';
    if (heroEl && imgUrl) {
      heroEl.style.setProperty(
        'background-image',
        'url("' + String(imgUrl).replace(/"/g, '%22') + '"), linear-gradient(135deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0.55) 100%), radial-gradient(circle at 30% 30%, rgba(167,139,250,0.25) 0%, transparent 60%), radial-gradient(circle at 80% 70%, rgba(6,182,212,0.25) 0%, transparent 60%)'
      );
      heroEl.style.setProperty('background-size', 'cover, auto, auto, auto');
      heroEl.style.setProperty('background-position', 'center, 0 0, 0 0, 0 0');
    }

    // CTA → reuse the global "plan this trip" bridge (pre-fills the setup
    // wizard with choice.place then opens it). The global __startInspirationTrip
    // already reads window.__lastInspirationChoice, which the renderer sets.
    var ctaBtn = slotEl.querySelector('#insp-widget-cta');
    if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
      // Replace any prior listener by cloning (idempotent re-adapt).
      var fresh = ctaBtn.cloneNode(true);
      if (ctaBtn.parentNode) ctaBtn.parentNode.replaceChild(fresh, ctaBtn);
      fresh.addEventListener('click', function () {
        try {
          if (typeof window.__startInspirationTrip === 'function') {
            window.__startInspirationTrip();
            return;
          }
          if (typeof window.globalShowPanel === 'function') window.globalShowPanel('favourites');
        } catch (_) { /* best-effort */ }
      });
    }
  }

  // Kick off the global inspiration pipeline and adapt the result into the
  // dashboard hero. Falls back silently to mount()'s own favourite/curated
  // card if the global is unavailable or returns no choice.
  function hydrateFromGlobal(slotEl, force) {
    if (!slotEl || typeof window.globalGenerateInspiration !== 'function') return;
    try {
      window.globalGenerateInspiration(
        !!window.lastApiResult,
        !!force,
        null,
        function (choice) { applyGlobalChoice(slotEl, choice); }
      );
    } catch (_) { /* best-effort */ }
  }

  // ─── Mount ─────────────────────────────────────────────────────────────
  function mountInspirationWidget(slotEl, props) {
    if (!slotEl) return;
    props = props || {};
    const locale = props.locale || detectLocale();
    const data = props.data || getFeatured();

    const localized = applyI18n(TEMPLATE, locale);
    slotEl.innerHTML = localized;

    // Post-render mutation: populate the data-bind spans.
    const setText = function (sel, val) {
      const el = slotEl.querySelector('[data-bind="' + sel + '"]');
      if (el) el.textContent = String(val || '');
    };

    setText('insp-tag', data.tag || '✨ Saved location');
    setText('insp-title', data.title || '');
    setText('insp-sub', data.sub || '');

    // Set the hero background image (if available) via inline style.
    // The .insp-hero CSS has overflow:hidden + gradient backgrounds;
    // we prepend an image layer so the gradient acts as a vignette overlay.
    var heroEl = slotEl.querySelector('#insp-hero-root');
    if (heroEl && data.image) {
      heroEl.style.setProperty(
        'background-image',
        'url("' + data.image.replace(/"/g, '%22') + '"), linear-gradient(135deg, rgba(0,0,0,0.10) 0%, rgba(0,0,0,0.55) 100%), radial-gradient(circle at 30% 30%, rgba(167,139,250,0.25) 0%, transparent 60%), radial-gradient(circle at 80% 70%, rgba(6,182,212,0.25) 0%, transparent 60%)'
      );
      heroEl.style.setProperty('background-size', 'cover, auto, auto, auto');
      heroEl.style.setProperty('background-position', 'center, 0 0, 0 0, 0 0');
    }

    // D.8 PR-N — Wire the CTA click to open the inspiration detail.
    // Tries globalShowPanel('favourites') first (the favourites panel shows
    // saved/curated locations), falls back to navigating via ctaHref.
    var ctaBtn = slotEl.querySelector('#insp-widget-cta');
    if (ctaBtn && typeof ctaBtn.addEventListener === 'function') {
      ctaBtn.addEventListener('click', function () {
        if (typeof window === 'undefined') return;
        try {
          if (typeof window.globalShowPanel === 'function') {
            window.globalShowPanel('favourites');
          } else if (data.ctaHref && data.ctaHref !== '#') {
            window.location.hash = data.ctaHref.replace(/^#?\/?/, '');
          }
        } catch (_) { /* best-effort */ }
      });
    }

    // P-: Wire the refresh button → re-roll the global inspiration pipeline
    // and re-adapt the result into this hero (force=true bypasses the cache).
    var refreshBtn = slotEl.querySelector('#insp-refresh-btn');
    if (refreshBtn && typeof refreshBtn.addEventListener === 'function') {
      refreshBtn.addEventListener('click', function () {
        try {
          refreshBtn.setAttribute('aria-busy', 'true');
          setTimeout(function () { refreshBtn.removeAttribute('aria-busy'); }, 2500);
          hydrateFromGlobal(slotEl, true);
        } catch (_) { /* best-effort */ }
      });
    }

    // P-: Wire the settings gear → open the Preferences dialog on the
    // inspiration section (mirrors the legacy FloatingInspiration behavior).
    var settingsBtn = slotEl.querySelector('#insp-settings-btn');
    if (settingsBtn && typeof settingsBtn.addEventListener === 'function') {
      settingsBtn.addEventListener('click', function () {
        try {
          if (typeof window.globalOpenPreferencesModal === 'function') {
            window.globalOpenPreferencesModal('inspiration');
          }
        } catch (_) { /* best-effort */ }
      });
    }

    // P-: Hydrate the hero from the global inspiration pipeline. The initial
    // favourite/curated card (above) renders instantly; this overlays the
    // richer real-data choice once the pipeline resolves (cache or RPC).
    hydrateFromGlobal(slotEl, false);
  }

  function unmountInspirationWidget(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  function refreshInspirationWidget(slotEl, data) {
    if (!slotEl) return;
    const props = {};
    if (data) props.data = data;
    mountInspirationWidget(slotEl, props);
  }

  // ─── Window-attachment ────────────────────────────────────────────────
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
