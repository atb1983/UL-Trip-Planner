/**
 * InspirationFullWidget.mjs — Extended Inspiration inspector panel.
 * ================================================================
 * Visual reskin with shared design language (photo-bg featured card
 * with a bottom-heavy dark scrim + photo-thumbnail list items with
 * emoji fallbacks). All colors route through design tokens; the only
 * dynamic inline style is the per-place background-image URL.
 *
 * Mount contract:
 *   window.mountInspirationFull(slotEl, props)
 *   window.unmountInspirationFull(slotEl)
 *
 * ESM module (PR-R4.5 Slice 1) — real exports, imported by index-shell
 */

  'use strict';

  // Real favourites/discovery data — the SAME pool the compact Inspiration
  // widget renders (appDataStore favourites > td_favourite_places >
  // td_discovery_places > td_saved_places). Falls back to the curated
  // PLACES pool below when the user has no saved places.
  import { getPlaces, formatPlace } from '/js/widgets/InspirationWidget.mjs';

  // ── Self-contained widget CSS (namespaced `.insp-full-*`) ──────────
  var INSP_FULL_CSS = ''
    + '.insp-full{padding:16px;font-family:Inter,sans-serif;color:var(--text-primary,#f8fafc)}'
    + '.insp-full-header{display:flex;align-items:center;gap:10px;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid var(--border-mockup,rgba(255,255,255,0.08))}'
    + '.insp-full-icon{font-size:20px;line-height:1}'
    + '.insp-full-title-stack{flex:1;min-width:0}'
    + '.insp-full-title{font-family:Sora,sans-serif;font-size:15px;font-weight:800;color:var(--text-primary,#f8fafc)}'
    + '.insp-full-sub{font-size:10px;color:var(--text-secondary,#94a3b8);margin-top:1px}'
    // ── Featured card: full-bleed photo with dark scrim ──
    + '.insp-full-hero{position:relative;border-radius:var(--radius,#12px);padding:18px;min-height:160px;display:flex;flex-direction:column;justify-content:flex-end;gap:6px;margin-bottom:14px;background-color:var(--glass-strong,#0f172a);background-size:cover;background-position:center;overflow:hidden;animation:inspFullEntrance 0.5s cubic-bezier(0.16,1,0.3,1);transition:transform 0.3s ease,box-shadow 0.3s ease;cursor:pointer}'
    + '.insp-full-hero::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,10,19,0.04) 0%,rgba(7,10,19,0.55) 55%,rgba(7,10,19,0.94) 100%);pointer-events:none;z-index:0}'
    + '.insp-full-hero:hover{transform:translateY(-2px);box-shadow:0 12px 36px rgba(0,0,0,0.45)}'
    + '.insp-full-hero-body{position:relative;z-index:1;display:flex;flex-direction:column;gap:6px;text-shadow:0 1px 6px rgba(0,0,0,0.55)}'
    + '.insp-full-hero-eyebrow{font-size:8px;font-weight:800;color:var(--accent,#06b6d4);text-transform:uppercase;letter-spacing:0.8px}'
    + '.insp-full-hero-name{font-size:18px;font-weight:850;color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;line-height:1.2;letter-spacing:-0.34px}'
    + '.insp-full-hero-region{font-size:10.5px;color:var(--text-secondary,#cbd5e1);font-weight:500}'
    + '.insp-full-hero-desc{font-size:11px;color:var(--text-primary,#f8fafc);opacity:0.85;line-height:1.5;margin-top:4px}'
    + '.insp-full-hero-chip{display:inline-flex;align-items:center;gap:4px;font-size:9.5px;color:var(--text-primary,#f8fafc);background:rgba(7,10,19,0.55);border:1px solid rgba(255,255,255,0.10);padding:4px 10px;border-radius:99px;font-weight:600;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);width:fit-content}'
    // ── List: each item is a 56px photo thumb + text ──
    + '.insp-full-list-title{font-size:9px;font-weight:800;color:var(--text-secondary,#94a3b8);text-transform:uppercase;letter-spacing:0.8px;margin-bottom:8px}'
    + '.insp-full-list{display:flex;flex-direction:column;gap:6px}'
    + '.insp-full-item{display:flex;align-items:flex-start;gap:12px;padding:10px 12px;background:rgba(255,255,255,0.03);border:1px solid var(--border-mockup,rgba(255,255,255,0.08));border-radius:10px;transition:transform 0.2s ease,border-color 0.2s ease,box-shadow 0.2s ease;cursor:pointer}'
    + '.insp-full-item:hover{transform:translateY(-1px);border-color:rgba(6,182,212,0.25);box-shadow:0 6px 18px rgba(0,0,0,0.35)}'
    + '.insp-full-thumb{width:56px;height:56px;flex-shrink:0;border-radius:8px;overflow:hidden;position:relative;background-color:var(--card,#111a2e);background-size:cover;background-position:center;border:1px solid rgba(255,255,255,0.06)}'
    + '.insp-full-thumb-emoji{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:24px;background:linear-gradient(135deg,rgba(167,139,250,0.18),rgba(6,182,212,0.10))}'
    + '.insp-full-item-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}'
    + '.insp-full-item-name{font-size:11.5px;font-weight:800;color:var(--text-primary,#f8fafc);font-family:Sora,sans-serif;letter-spacing:-0.2px}'
    + '.insp-full-item-region{font-size:9.5px;color:var(--text-secondary,#94a3b8);font-weight:600;letter-spacing:0.4px;text-transform:uppercase}'
    + '.insp-full-item-desc{font-size:10px;color:var(--text-secondary,#cbd5e1);line-height:1.45}'
    + '.insp-full-item-arrow{margin-left:auto;color:var(--accent,#06b6d4);font-weight:800;font-size:13px;align-self:center}'
    + '@keyframes inspFullEntrance{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}'
    + '@media (prefers-reduced-motion:reduce){.insp-full-hero{animation:none !important;transition:none !important}.insp-full-item{transition:none !important}}';

  // ── Curated destination pool ──────────────────────────────────────
  // `img` URLs use Unsplash CDN (no API key required).
  // Every entry MUST have `img` so the featured card and list thumbs
  // render with real photos; entries without `img` fall back to the
  // emoji variant of `.insp-full-thumb`.
  var PLACES = [
    { name: 'Chamonix, FR',       region: 'French Alps',  desc: 'The heart of the French Alps — iconic trails and high-alpine views.',            emoji: '🏔️', img: 'https://images.unsplash.com/photo-1505765050516-f72dcac9c60e?auto=format&fit=crop&w=1200&q=80' },
    { name: 'Yosemite, US',       region: 'California',   desc: 'Vast wilderness and granite monoliths. A must-do for any hiker.',              emoji: '🌲', img: 'https://images.unsplash.com/photo-1472396961693-142e6e269027?auto=format&fit=crop&w=1200&q=80' },
    { name: 'Dolomites, IT',      region: 'Italian Alps', desc: 'Sharp limestone peaks and perfect alpine meadows at altitude.',              emoji: '🏔️', img: 'https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&w=1200&q=80' },
    { name: 'Patagonia, CL',      region: 'Chile',        desc: 'Towering peaks, glaciers, and the wind-swept Patagonian steppe.',             emoji: '🏕️', img: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?auto=format&fit=crop&w=1200&q=80' },
    { name: 'Mount Fuji, JP',     region: 'Japan',        desc: 'Japan\u2019s iconic peak with ancient shrines and stunning sunrise views.',     emoji: '🗻', img: 'https://images.unsplash.com/photo-1495616811223-4d98c6e9c869?auto=format&fit=crop&w=1200&q=80' },
    { name: 'Cinque Terre, IT',   region: 'Liguria',      desc: 'Five pastel villages linked by cliffside trails above azure water.',          emoji: '🌊', img: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=1200&q=80' },
    { name: 'Lofoten, NO',        region: 'Norway',       desc: 'Dramatic granite spires rising from the sea under shifting Arctic light.',     emoji: '🏔️', img: 'https://images.unsplash.com/photo-1500534623283-312aade485b7?auto=format&fit=crop&w=1200&q=80' },
    { name: 'Torres del Paine',   region: 'Chile',        desc: 'Granite spires, glacial lakes, and the iconic W trek circuit.',                emoji: '🌬️', img: 'https://images.unsplash.com/photo-1500964757637-c85e8a162699?auto=format&fit=crop&w=1200&q=80' }
  ];

  function _isRenderableImage(value) {
    if (typeof value !== 'string') return false;
    var trimmed = value.trim();
    return trimmed !== '' && trimmed !== 'null' && trimmed !== 'undefined';
  }

  // Escape user-derived strings at the innerHTML output boundary (real
  // saved-place names/descriptions now flow through this panel).
  function _esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function _safeBgUrl(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '%22')
      .replace(/'/g, '%27');
  }

  function _renderThumb(p) {
    if (_isRenderableImage(p.img)) {
      return '<div class="insp-full-thumb" style="background-image:url(\'' + _safeBgUrl(p.img) + '\');" aria-hidden="true"></div>';
    }
    return '<div class="insp-full-thumb" aria-hidden="true"><span class="insp-full-thumb-emoji">' + (p.emoji || '✨') + '</span></div>';
  }

  function _renderListItem(p) {
    var name = p.name || '';
    var region = p.region || '';
    var desc = p.desc || '';
    return '<div class="insp-full-item" tabindex="0" role="button" aria-label="' + _esc(((window.globalT&&window.globalT('widget.inspiration.exploreAria')!=='widget.inspiration.exploreAria')?window.globalT('widget.inspiration.exploreAria'):'Explore {name}').replace('{name}', name)) + '">' +
      _renderThumb(p) +
      '<div class="insp-full-item-body">' +
        '<div class="insp-full-item-name">' + _esc(name) + '</div>' +
        (region ? '<div class="insp-full-item-region">' + _esc(region) + '</div>' : '') +
        '<div class="insp-full-item-desc">' + _esc(desc) + '</div>' +
      '</div>' +
      '<span class="insp-full-item-arrow" aria-hidden="true">→</span>' +
    '</div>';
  }

  // Build the destination pool: real saved places first (formatted like
  // the compact widget), curated pool as the fallback so the panel is
  // never empty for first-time users.
  function _buildPool() {
    var pool = [];
    var real = false;
    try {
      var places = getPlaces();
      if (Array.isArray(places)) {
        for (var i = 0; i < places.length; i++) {
          var f = formatPlace(places[i]);
          if (!f || !f.title) continue;
          pool.push({
            name: f.title,
            region: f.location || '',
            desc: f.sub || '',
            emoji: f.emoji || '✨',
            img: f.image || ''
          });
        }
      }
    } catch (_) {}
    if (pool.length === 0) {
      pool = PLACES.slice(0);
    } else {
      real = true;
    }
    return { pool: pool, real: real };
  }

  function mountInspirationFull(slotEl, props) {
    if (!slotEl) return;
    props = props || {};

    var built = _buildPool();
    var pool = built.pool;
    var featured = pool[0];
    var others = pool.slice(1);
    var featuredImgStyle = _isRenderableImage(featured.img)
      ? ' style="background-image:url(\'' + _safeBgUrl(featured.img) + '\');"'
      : '';

    var html =
      '<style>' + INSP_FULL_CSS + '</style>' +
      '<div class="insp-full">' +
        '<div class="insp-full-header">' +
          '<span class="insp-full-icon" aria-hidden="true">✨</span>' +
          '<div class="insp-full-title-stack">' +
            '<div class="insp-full-title">Destination Ideas</div>' +
            '<div class="insp-full-sub">' + pool.length + ' ' + (built.real ? 'saved destinations' : 'curated destinations') + '</div>' +
          '</div>' +
        '</div>' +
        // Featured card — full-bleed photo with dark scrim.
        '<div class="insp-full-hero"' + featuredImgStyle + ' role="button" tabindex="0" aria-label="' + _esc(((window.globalT&&window.globalT('widget.inspiration.exploreAria')!=='widget.inspiration.exploreAria')?window.globalT('widget.inspiration.exploreAria'):'Explore {name}').replace('{name}', featured.name)) + '">' +
          '<div class="insp-full-hero-body">' +
            '<span class="insp-full-hero-chip">⭐ ' + _esc(((window.globalT&&window.globalT('widget.inspiration.featured')!=='widget.inspiration.featured')?window.globalT('widget.inspiration.featured'):'Featured')) + '</span>' +
            '<div class="insp-full-hero-eyebrow">' + _esc(featured.region || ((window.globalT&&window.globalT('widget.inspiration.curatedDestination')!=='widget.inspiration.curatedDestination')?window.globalT('widget.inspiration.curatedDestination'):'Curated destination')) + '</div>' +
            '<div class="insp-full-hero-name">' + _esc(featured.name) + '</div>' +
            '<div class="insp-full-hero-desc">' + _esc(featured.desc) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="insp-full-list-title">More Destinations</div>' +
        '<div class="insp-full-list">';

    for (var i = 0; i < others.length; i++) {
      html += _renderListItem(others[i]);
    }

    html += '</div></div>';
    slotEl.innerHTML = html;
  }

  function unmountInspirationFull(slotEl) {
    if (slotEl) slotEl.innerHTML = '';
  }

  if (typeof window !== 'undefined') {
    window.InspirationFullTemplate = null;
    window.mountInspirationFull = mountInspirationFull;
    window.unmountInspirationFull = unmountInspirationFull;
    if (window.WidgetRegistry && typeof window.WidgetRegistry.register === 'function') {
      window.WidgetRegistry.register('InspirationFull', { mount: mountInspirationFull, unmount: unmountInspirationFull });
    }
  }
// PR-R4.5 Slice 1: real ESM module. `window.*` assignments below are a
// compatibility bridge for legacy consumers; the canonical API is the export list.
export { mountInspirationFull, unmountInspirationFull };
