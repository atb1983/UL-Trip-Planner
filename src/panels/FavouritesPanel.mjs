/**
 * FavouritesPanel — P5.3 + T.22 PR-N — inspector-slot adapter for Favourites.
 * ===========================================================================
 *
 * Renders saved places from FavoritePlacesRepository into the inspector slot
 * (`#shell-inspector`, fixed 420px column). Mirrors the
 * `proposal/dashboard_mockup.html`'s "open favourite panel" chrome:
 *   - Header bar with title + dynamic "<n> saved" status chip + close ✕ button
 *   - Body `.fav-quick-grid` of `.fav-quick-card` items (thumb + name +
 *     location + tags); click selects the destination + closes the panel.
 *   - Empty-state mini card explaining how to add favourites
 *   - Footer CTA "Open Full Favourites Panel" (full table view in
 *     #favourites-inline-container via globalOpenFavouritesPanelInline)
 *
 * P.1: Removed auto-call to globalOpenFavouritesPanelInline (the
 * target #setup-view is permanently hidden post-Phase 105).
 *
 * T.22 — designingContext:true prepends a purple "← Back to Trip Designer"
 * bar so the panel mounted from the trip-designer's rail stays scoped.
 *
 * NO `import` statements — GAS include-pipeline gotcha.
 * Tests: src/panels/panel-content.tests.js
 */

var FAVOURITES_PANEL_ID = 'favourites';

function _esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function _escAttr(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;');
}

/**
 * Pull the live favourites list. First tries the canonical repository
 * singleton, then falls back to the localStorage mirror that the
 * FloatingFavouriteLocations widget writes after a server roundtrip.
 * Defensive try/catch around every read — never throws.
 * @returns {Array<object>}
 */
function _readPlaces() {
  var places = [];
  if (typeof window === 'undefined') return places;
  // Primary: FavoritePlacesRepository singleton (P5.x canonical).
  try {
    var repo = window.FavoritePlacesRepository;
    if (repo && typeof repo.getAll === 'function') {
      var all = repo.getAll();
      if (Array.isArray(all)) places = all;
    }
  } catch (_) { /* fall through */ }
  if (places.length) return places;
  // Fallback: localStorage mirror written by FloatingFavouriteLocations + V2 panel.
  try {
    if (window.localStorage) {
      var raw = window.localStorage.getItem('td_favourite_places');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) places = parsed;
      }
    }
  } catch (_) { /* fall through */ }
  return places;
}

/**
 * Compose the header "X saved" suffix label. English-only for now
 * (matches the rest of the inspector chrome; i18n walker covers the
 * data-i18n hooks independently).
 * @param {number} count
 * @returns {string}
 */
function _savedCountLabel(count) {
  return count + ' saved';
}

/**
 * Choose a thumb emoji for the given favourite. Uses an explicit `icon`
 * or `tags[0]` if present, else a neutral 📍. We deliberately do NOT
 * synthesize terrain emojis — that would lie to the user about the
 * trip profile. The mockup's pre-baked thumbs are display-only.
 * @param {object} p
 * @returns {string}
 */
function _thumbForPlace(p) {
  if (!p || typeof p !== 'object') return '📍';
  if (p.icon) return String(p.icon).slice(0, 2);
  if (Array.isArray(p.tags) && p.tags[0]) return '🏷️';
  return '📍';
}

/**
 * Pull the favourite's displayable tags. Returns an empty array when
 * none present (the mockup pre-bakes Peak/Park/Autumn — we don't fake).
 * @param {object} p
 * @returns {string[]}
 */
function _tagsForPlace(p) {
  if (!p || !Array.isArray(p.tags)) return [];
  var out = [];
  for (var i = 0; i < Math.min(p.tags.length, 3); i++) {
    var t = p.tags[i];
    if (t != null && String(t).trim()) out.push(_esc(String(t)));
  }
  return out;
}

/**
 * Build the panel body HTML string. Extracted from mount() so
 * `getContent()` (called by `globalShowPanel('favourites')`) returns
 * the same markup without mutating any DOM node.
 * @param {object} [props]
 * @returns {string} HTML markup
 */
function _favouritesPanelBuildBodyHtml(props) {
  // P5.12 PR-N — the panel body lives inside a single inner <div> that
  // owns the flex column layout (header / scrollable body / footer CTA).
  // The inspector slot itself (#shell-inspector) keeps its default
  // block layout — InspectorSlot.unmountCurrent() resets innerHTML on
  // panel swap so this wrapper is gone before the next mount, leaving
  // no style leak to sibling panels (Map / Crew / Celestial / Lunar /
  // Preferences / etc.).
  //
  // The .sheet-condensed / .sheet-full-only wrappers live INSIDE the
  // .fav-panel-inner so the flex column layout (height:100%) still works.
  var html = '<div class="fav-panel-inner" style="display:flex;flex-direction:column;height:100%;overflow:hidden">';
  // T.15 — designing-context back-to-designer bar.
  if (props && props.designingContext === true) {
    html += '<div data-td-designing-context="1" style="background:rgba(167,139,250,.10);border:1px solid rgba(167,139,250,.30);padding:8px 12px;margin:0 12px 8px;border-radius:8px;display:flex;align-items:center;gap:8px"><button type="button" id="fav-panel-back-to-td" style="background:transparent;border:none;color:#a78bfa;cursor:pointer;font-size:11px;font-weight:700;padding:0;font-family:inherit">← Back to Trip Designer</button></div>';
  }

  var places = _readPlaces();
  var count = places.length;

  // ── Condensed wrapper ──
  html += '<div class="sheet-condensed"><div style="display:flex;flex-direction:column;flex:1;min-height:0">';

  // Header bar
  html += '<div class="fav-panel-head" id="fav-panel-head" style="padding:14px 14px 10px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-bottom:1px solid rgba(255,255,255,.06);background:linear-gradient(135deg,rgba(245,158,11,.06) 0%,transparent 70%)">'
    +   '<div style="display:flex;align-items:center;gap:8px;min-width:0">'
    +     '<span aria-hidden="true" style="font-size:18px;line-height:1">⭐</span>'
    +     '<span style="font-size:13px;font-weight:800;color:#f8fafc;letter-spacing:.6px;text-transform:uppercase;white-space:nowrap">Favourites</span>'
    +     '<span id="fav-saved-chip" class="chip ok" style="display:inline-flex;align-items:center;gap:4px;background:rgba(16,185,129,.10);border:1px solid rgba(16,185,129,.30);color:#10b981;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;flex-shrink:0;white-space:nowrap" aria-label="' + _escAttr(_savedCountLabel(count)) + '">'
    +       '<span aria-hidden="true" style="width:5px;height:5px;border-radius:50%;background:#10b981;box-shadow:0 0 6px rgba(16,185,129,.6);display:inline-block"></span>'
    +       _esc(_savedCountLabel(count))
    +     '</span>'
    +   '</div>'
    +   '<button type="button" id="fav-panel-close" aria-label="Close favourites" style="background:transparent;border:1px solid rgba(255,255,255,.08);color:#94a3b8;cursor:pointer;font-size:14px;line-height:1;padding:6px 8px;border-radius:6px;font-family:inherit;flex-shrink:0;transition:all .15s ease">✕</button>'
    + '</div>';

  // Body — first 4 favourites
  if (count > 0) {
    html += '<div class="fav-quick-grid" id="fav-quick-grid" style="padding:8px 10px 4px;display:flex;flex-direction:column;gap:6px;overflow-y:auto;flex:1;min-height:0">';
    var maxCards = Math.min(count, 4);
    for (var i = 0; i < maxCards; i++) {
      var p = places[i];
      var name = (p && (p.name || p.locationName || p.city)) || 'Location';
      var region = (p && p.region) || '';
      var country = (p && p.country) || '';
      var loc = [region, country].filter(Boolean).join(', ');
      var lat = (p && typeof p.lat === 'number') ? p.lat : null;
      var lon = (p && typeof p.lon === 'number') ? p.lon : null;
      var thumb = _thumbForPlace(p);
      var tags = _tagsForPlace(p);
      var cardId = (p && (p.id || p._id)) ? (p.id || p._id) : ('fav-quick-' + i);

      var dataAttrs = ' data-fav-card="' + _escAttr(cardId) + '"'
        + ' data-name="' + _escAttr(name) + '"';
      if (lat != null) dataAttrs += ' data-lat="' + lat + '"';
      if (lon != null) dataAttrs += ' data-lon="' + lon + '"';

      html += '<button type="button" class="fav-quick-card"'
        +   dataAttrs
        +   ' style="background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.06);border-radius:10px;padding:10px;display:flex;align-items:flex-start;gap:10px;text-align:left;cursor:pointer;font-family:inherit;color:inherit;width:100%;transition:all .15s ease"'
        +   ' aria-label="' + _escAttr(name) + (_locString(loc, lat, lon) ? ' · ' + _esc(_locString(loc, lat, lon)) : '') + '">'
        +   '<span class="fav-quick-thumb" aria-hidden="true" style="flex-shrink:0;width:36px;height:36px;border-radius:8px;background:linear-gradient(135deg,rgba(167,139,250,.18) 0%,rgba(6,182,212,.10) 100%);display:flex;align-items:center;justify-content:center;font-size:18px;line-height:1">' + _esc(thumb) + '</span>'
        +   '<span class="fav-quick-body" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px">'
        +     '<span class="fav-quick-name" style="font-size:13px;font-weight:800;color:#f8fafc;letter-spacing:.2px;line-height:1.2;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(name) + '</span>'
        +     '<span class="fav-quick-loc" style="font-size:10.5px;color:#94a3b8;line-height:1.45;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'
        +       '📍 ' + _esc(_locString(loc, lat, lon))
        +     '</span>';
      if (tags.length) {
        html += '<span class="fav-quick-tags" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">';
        for (var j = 0; j < tags.length; j++) {
          html += '<span class="fav-quick-tag" style="display:inline-flex;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.06);padding:2px 7px;border-radius:999px;font-size:9px;color:#cbd5e1;line-height:1">' + tags[j] + '</span>';
        }
        html += '</span>';
      }
      html += '</span></button>';
    }
    html += '</div>';
  } else {
    html += '<div class="fav-empty" id="fav-empty" style="padding:34px 24px 24px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:6px">'
      +   '<span aria-hidden="true" style="font-size:30px;opacity:.55;margin-bottom:2px">⭐</span>'
      +   '<strong style="color:#f8fafc;font-size:13px;font-weight:800;letter-spacing:.4px;text-transform:uppercase">No favourites yet</strong>'
      +   '<span style="font-size:11.5px;color:#94a3b8">Save locations from the map or trip planner.</span>'
      + '</div>';
  }

  // Footer CTA
  html += '<button type="button" id="fav-panel-open-full" aria-label="Open full favourites panel" style="display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:calc(100% - 24px);margin:10px 12px 14px;padding:11px 14px;border:1px solid rgba(6,182,212,.30);border-radius:10px;background:rgba(6,182,212,.08);color:#06b6d4;cursor:pointer;text-align:left;font-family:inherit;flex-shrink:0">'
    +   '<span style="display:flex;align-items:center;gap:8px;font-size:11px;font-weight:800;letter-spacing:.5px;text-transform:uppercase"><span aria-hidden="true" style="font-size:14px;line-height:1">⭐</span> Open Full Favourites Panel</span>'
    +   '<span style="font-size:9.5px;color:#94a3b8;letter-spacing:.2px;text-transform:none;font-weight:600">Search · filter · add new locations</span>'
    + '</button>';

  html += '</div></div>'; // close inner flex .sheet-condensed

  // ── Full-only wrapper ──
  html += '<div class="sheet-full-only"><div style="display:flex;flex-direction:column;flex:1;min-height:0">';
  html += '<div style="padding:24px 14px 8px"><div style="font-size:22px;margin-bottom:4px">⭐</div>'
    + '<div style="font-size:14px;font-weight:800;color:#f8fafc">Favourites</div>'
    + '<div style="font-size:11px;color:#94a3b8;margin-top:2px">All saved locations — expanded mode</div></div>';
  if (count > 0) {
    html += '<div class="fav-quick-grid" style="padding:8px 10px 4px;display:flex;flex-direction:column;gap:6px;overflow-y:auto;flex:1;min-height:0">';
    var allCards = Math.min(count, 24);
    for (var k = 0; k < allCards; k++) {
      var pf = places[k];
      var nf = (pf && (pf.name || pf.locationName || pf.city)) || 'Location';
      var rf = (pf && pf.region) || '';
      var cf = (pf && pf.country) || '';
      var lf = [rf, cf].filter(Boolean).join(', ');
      var latf = (pf && typeof pf.lat === 'number') ? pf.lat : null;
      var lonf = (pf && typeof pf.lon === 'number') ? pf.lon : null;
      var thumbf = _thumbForPlace(pf);
      var tagsf = _tagsForPlace(pf);
      var cardIdf = (pf && (pf.id || pf._id)) ? (pf.id || pf._id) : ('fav-full-' + k);
      html += '<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.04)">'
        + '<span style="font-size:18px;line-height:1">' + _esc(thumbf) + '</span>'
        + '<div style="flex:1;min-width:0">'
        + '<div style="font-size:13px;font-weight:700;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + _esc(nf) + '</div>'
        + '<div style="font-size:10.5px;color:#94a3b8">📍 ' + _esc(_locString(lf, latf, lonf)) + '</div>'
        + '</div></div>';
    }
    html += '</div>';
  } else {
    html += '<div style="padding:34px 24px 24px;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6;flex:1">'
      + '<p>Save locations from the map or trip planner to build your favourites list.</p>'
      + '</div>';
  }
  html += '</div></div>'; // close inner flex .sheet-full-only

  // Close the .fav-panel-inner wrapper
  html += '</div>';

  return html;
}

/**
 * Compose the displayable location string (region + country if present,
 * else "lat°, lon°" if coords available, else empty).
 * @param {string} loc  - "region, country" or ""
 * @param {number|null} lat
 * @param {number|null} lon
 * @returns {string}
 */
function _locString(loc, lat, lon) {
  if (loc) return loc;
  if (lat != null && lon != null) {
    return Number(lat).toFixed(3) + '°, ' + Number(lon).toFixed(3) + '°';
  }
  return '';
}

/**
 * Mount the Favourites panel into the inspector slot.
 * @param {HTMLElement} slotEl
 * @param {object} [props]
 */
function favouritesPanelMount(slotEl, props) {
  if (!slotEl) return;
  // The flex column layout lives on the inner .fav-panel-inner wrapper
  // (see _favouritesPanelBuildBodyHtml). We do NOT mutate slotEl.style
  // directly so a subsequent panel mount (Map / Crew / Celestial /
  // Lunar / Preferences) inherits a clean slot. InspectorSlot
  // .unmountCurrent() clears innerHTML, which tears down the wrapper
  // — the slot's own display / flexDirection stay at their defaults.
  slotEl.innerHTML = _favouritesPanelBuildBodyHtml(props);

  // T.15 — designing-context back-to-designer CTA.
  var backBtn = slotEl.querySelector('#fav-panel-back-to-td');
  if (backBtn) {
    backBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
        if (window.globalShellMode && typeof window.globalShellMode.set === 'function') window.globalShellMode.set('designing');
      } catch (err) { console.warn('[FavouritesPanel] back-to-td click threw:', err); }
    });
  }

  // T.22 — close-button dismisses the inspector column (drops
  // .inspector-open, leaves the rail icon clickable for re-open).
  var closeBtn = slotEl.querySelector('#fav-panel-close');
  if (closeBtn) {
    closeBtn.addEventListener('click', function () {
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') window.globalRightInspector.close();
      } catch (err) { console.warn('[FavouritesPanel] close click threw:', err); }
    });
  }

  // T.22 — each quick-card select+closes. Picking a favourite from
  // the rail-mounted list IS the expected search → save → plan flow:
  // fire globalSelectLocation (existing unified entry point that
  // populates the trip planner's location input AND triggers a
  // globalRefreshMissionData). Close the panel afterwards so the
  // canvas re-mount is visible. We guard with `if (name)` so a
  // malformed card (legacy data missing name) does not fire the
  // post-RPC globalRefreshMissionData path with empty params.
  //
  // P5.12 PR-N — iterate via NodeList.forEach so each click handler
  // closes over its OWN `card` reference. A `for (var ci = …) { var
  // card = cards[ci]; card.addEventListener(…) }` loop would hoist
  // `var card` to function scope, so every handler would end up
  // reading the LAST card's dataset after the loop completes (every
  // favourite in the list selects the last one). forEach hands each
  // iteration a fresh `card` argument scoped to the callback.
  var cards = slotEl.querySelectorAll('.fav-quick-card');
  cards.forEach(function (card) {
    card.addEventListener('click', function () {
      var name = card.dataset.name || '';
      // Fall through to close-only when no name is present — skipping
      // globalSelectLocation avoids a wasted getGearData RPC.
      if (name && typeof window.globalSelectLocation === 'function') {
        var lat = card.dataset.lat ? parseFloat(card.dataset.lat) : NaN;
        var lon = card.dataset.lon ? parseFloat(card.dataset.lon) : NaN;
        try {
          window.globalSelectLocation(
            name,
            isNaN(lat) ? null : lat,
            isNaN(lon) ? null : lon
          );
        } catch (err) { console.warn('[FavouritesPanel] globalSelectLocation threw:', err); }
      }
      try {
        if (window.globalRightInspector && typeof window.globalRightInspector.close === 'function') {
          window.globalRightInspector.close();
        }
      } catch (err) { console.warn('[FavouritesPanel] close threw:', err); }
    });
  });

  // Footer CTA — open the full V2 favourites table view
  // (#favourites-inline-container via globalOpenFavouritesPanelInline).
  var cta = slotEl.querySelector('#fav-panel-open-full');
  if (cta) {
    cta.addEventListener('click', function () {
      // A.7 — call the real full-view opener directly. The previous
      // A.6 fallback `globalShowPanel('favourites')` was itself a self-loop
      // (the panel ID matches the registerPanel ID) and is dead code in
      // production (the opener always loads via FavouritesPanel.html).
      try {
        if (typeof window.globalOpenFavouritesPanelInline === 'function') {
          window.globalOpenFavouritesPanelInline();
        }
      } catch (err) { console.warn('[FavouritesPanel] open-full click threw:', err); }
    });
  }
}

function favouritesPanelUnmount() { /* no-op — flex layout lives on the inner .fav-panel-inner wrapper, cleared with innerHTML on next mount */ }

function favouritesPanelRefresh(slotEl, props) { favouritesPanelMount(slotEl, props); }

var FavouritesPanel = {
  mount: favouritesPanelMount,
  unmount: favouritesPanelUnmount,
  refresh: favouritesPanelRefresh,
  // A.1 — see PreferencesPanel.getContent comment for the rationale.
  getContent: function (props) { return _favouritesPanelBuildBodyHtml(props); }
};

if (typeof window !== 'undefined') {
  window.FavouritesPanel = FavouritesPanel;
}
